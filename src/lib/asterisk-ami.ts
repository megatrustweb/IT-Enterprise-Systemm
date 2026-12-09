import net from "node:net";

type AmiPacket = Record<string, string>;

export type ClickToCallPayload = {
  agentExtension: string;
  customerPhone: string;
  callerId?: string;
  agentTech?: string;
  timeoutMs?: number;
};

export type ClickToCallResult = {
  actionId: string;
  response: string;
  message?: string;
  channel: string;
  context: string;
  exten: string;
};

const amiConfig = {
  host: "188.40.242.103",
  port: 5038,
  username: "suitecrm_ami",
  password: "MegaTrustAmi2026",
  defaultContext: process.env.FREEPBX_AMI_CONTEXT ?? "from-internal",
  defaultTech: process.env.FREEPBX_AMI_AGENT_TECH ?? "PJSIP",
};

function createActionId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeExtension(value: string) {
  const cleaned = String(value ?? "").replace(/[^\d*#]/g, "");
  if (!cleaned || cleaned.length > 12) {
    throw new Error("Invalid agent extension.");
  }
  return cleaned;
}

function sanitizePhone(value: string) {
  const cleaned = String(value ?? "").replace(/[^\d+]/g, "");
  const digits = cleaned.replace(/\D/g, "");
  if (!digits || digits.length < 7 || digits.length > 16) {
    throw new Error("Invalid customer phone number.");
  }
  return cleaned.startsWith("+") ? cleaned : digits;
}

function serializeAmiAction(action: Record<string, string | number | boolean | undefined>) {
  // AMI frames are CRLF-delimited key:value lines; a CR/LF inside ANY value would
  // inject extra AMI headers or whole actions (e.g. a crafted CallerID smuggling an
  // Originate/Command). Strip CR/LF/control chars from every value here, at the
  // serialization boundary, so no field — sanitized upstream or not — can break out.
  const clean = (v: string | number | boolean) => String(v).replace(/[\r\n\x00-\x1f]/g, " ");
  return `${Object.entries(action)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${key}: ${clean(value as string | number | boolean)}`)
    .join("\r\n")}\r\n\r\n`;
}

function parseAmiPacket(raw: string): AmiPacket {
  return raw.split(/\r?\n/).reduce<AmiPacket>((packet, line) => {
    const separatorIndex = line.indexOf(":");
    if (separatorIndex === -1) return packet;

    const key = line.slice(0, separatorIndex).trim();
    const value = line.slice(separatorIndex + 1).trim();
    if (key) packet[key] = value;
    return packet;
  }, {});
}

function waitForAmiResponse(socket: net.Socket, actionId: string, timeoutMs: number) {
  return new Promise<AmiPacket>((resolve, reject) => {
    let buffer = "";

    const cleanup = () => {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("close", onClose);
    };

    const onError = (error: Error) => {
      cleanup();
      reject(error);
    };

    const onClose = () => {
      cleanup();
      reject(new Error(`AMI socket closed before response for ${actionId}.`));
    };

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const packets = buffer.split(/\r?\n\r?\n/);
      buffer = packets.pop() ?? "";

      for (const packetText of packets) {
        const packet = parseAmiPacket(packetText);
        if (packet.ActionID === actionId && packet.Response) {
          cleanup();
          resolve(packet);
          return;
        }
      }
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`AMI action ${actionId} timed out after ${timeoutMs}ms.`));
    }, timeoutMs);

    socket.on("data", onData);
    socket.on("error", onError);
    socket.on("close", onClose);
  });
}

function connectToAmi(timeoutMs: number) {
  return new Promise<net.Socket>((resolve, reject) => {
    const socket = net.createConnection({ host: amiConfig.host, port: amiConfig.port });

    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`AMI connection timed out after ${timeoutMs}ms.`));
    }, timeoutMs);

    socket.once("connect", () => {
      clearTimeout(timer);
      socket.setKeepAlive(false);
      resolve(socket);
    });

    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function sendAmiAction(
  socket: net.Socket,
  action: Record<string, string | number | boolean | undefined>,
  timeoutMs: number,
) {
  const actionId = String(action.ActionID ?? createActionId(String(action.Action ?? "action").toLowerCase()));
  const responsePromise = waitForAmiResponse(socket, actionId, timeoutMs);
  socket.write(serializeAmiAction({ ...action, ActionID: actionId }));
  const response = await responsePromise;

  if (String(response.Response).toLowerCase() === "error") {
    throw new Error(response.Message || `AMI action ${action.Action} failed.`);
  }

  return response;
}

export async function originateClickToCall(payload: ClickToCallPayload): Promise<ClickToCallResult> {
  const agentExtension = sanitizeExtension(payload.agentExtension);
  const customerPhone = sanitizePhone(payload.customerPhone);
  const timeoutMs = payload.timeoutMs ?? 30_000;
  const agentTech = String(payload.agentTech || amiConfig.defaultTech).replace(/[^\w-]/g, "");
  const channel = `${agentTech}/${agentExtension}`;
  const context = amiConfig.defaultContext;
  const actionId = createActionId("click2call");
  let socket: net.Socket | null = null;

  try {
    socket = await connectToAmi(8_000);

    await sendAmiAction(
      socket,
      {
        Action: "Login",
        Username: amiConfig.username,
        Secret: amiConfig.password,
        Events: "off",
      },
      8_000,
    );

    const originateResponse = await sendAmiAction(
      socket,
      {
        Action: "Originate",
        ActionID: actionId,
        Channel: channel,
        Context: context,
        Exten: customerPhone,
        Priority: 1,
        CallerID: payload.callerId ?? `MegaMatrix <${agentExtension}>`,
        Timeout: timeoutMs,
        Async: "true",
        Variable: `MEGAMATRIX_AGENT=${agentExtension},MEGAMATRIX_DESTINATION=${customerPhone}`,
      },
      10_000,
    );

    socket.write(
      serializeAmiAction({
        Action: "Logoff",
        ActionID: createActionId("logoff"),
      }),
    );

    return {
      actionId,
      response: originateResponse.Response,
      message: originateResponse.Message,
      channel,
      context,
      exten: customerPhone,
    };
  } finally {
    socket?.end();
    socket?.destroy();
  }
}
