import net from "node:net";
import { NextRequest, NextResponse } from "next/server";
import { readSession, isReadOnlyMonitor } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AmiPacket = Record<string, string>;

type ClickToCallBody = {
  targetExt?: string;
};

/**
 * AMI is call control: whoever holds this password can originate calls on the PBX,
 * read channel state and hang up live conversations. The password used to sit in
 * this file as a literal fallback, which put it in every clone of the repository
 * and in every built bundle on disk. It is read from the environment only now, and
 * an unset variable refuses the request instead of trying a published one.
 *
 * Host, port, username and channel keep their defaults: they are addresses and
 * names, not secrets, and losing them would only break the feature.
 */
const amiConfig = {
  host: process.env.FREEPBX_AMI_HOST ?? "10.10.2.11",
  port: Number(process.env.FREEPBX_AMI_PORT ?? 5038),
  username: process.env.FREEPBX_AMI_USERNAME ?? "crm_click",
  password: (process.env.FREEPBX_AMI_PASSWORD ?? "").trim(),
  sourceChannel: process.env.FREEPBX_CLICK_TO_CALL_SOURCE ?? "PJSIP/102",
  context: process.env.FREEPBX_CLICK_TO_CALL_CONTEXT ?? "from-internal",
};

function sanitizeExtension(value: string) {
  const cleaned = String(value ?? "").replace(/[^\d*#]/g, "");
  if (!cleaned || cleaned.length > 12) {
    throw new Error("Invalid target extension.");
  }
  return cleaned;
}

function actionId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function serializeAction(action: Record<string, string | number | undefined>) {
  return `${Object.entries(action)
    .filter(([, value]) => value !== undefined && value !== "")
    .map(([key, value]) => `${key}: ${value}`)
    .join("\r\n")}\r\n\r\n`;
}

function parsePacket(raw: string): AmiPacket {
  return raw.split(/\r?\n/).reduce<AmiPacket>((packet, line) => {
    const separator = line.indexOf(":");
    if (separator === -1) return packet;

    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key) packet[key] = value;
    return packet;
  }, {});
}

function connectToAmi(timeoutMs = 8000) {
  return new Promise<net.Socket>((resolve, reject) => {
    const socket = net.createConnection({
      host: amiConfig.host,
      port: amiConfig.port,
    });

    const timer = windowlessTimeout(() => {
      socket.destroy();
      reject(
        new Error(
          `Unable to reach FreePBX AMI at ${amiConfig.host}:${amiConfig.port}.`,
        ),
      );
    }, timeoutMs);

    socket.once("connect", () => {
      clearTimeout(timer);
      socket.setKeepAlive(false);
      resolve(socket);
    });

    socket.once("error", (error) => {
      clearTimeout(timer);
      reject(
        new Error(
          `AMI TCP connection failed: ${error instanceof Error ? error.message : "unknown socket error"}`,
        ),
      );
    });
  });
}

function windowlessTimeout(callback: () => void, timeoutMs: number) {
  return setTimeout(callback, timeoutMs);
}

function waitForResponse(socket: net.Socket, expectedActionId: string, timeoutMs = 8000) {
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
      reject(new Error(`AMI socket closed before ${expectedActionId} response.`));
    };

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const packets = buffer.split(/\r?\n\r?\n/);
      buffer = packets.pop() ?? "";

      for (const packetText of packets) {
        const packet = parsePacket(packetText);
        if (packet.ActionID === expectedActionId && packet.Response) {
          cleanup();
          resolve(packet);
          return;
        }
      }
    };

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`AMI action ${expectedActionId} timed out.`));
    }, timeoutMs);

    socket.on("data", onData);
    socket.on("error", onError);
    socket.on("close", onClose);
  });
}

async function sendAmiAction(
  socket: net.Socket,
  action: Record<string, string | number | undefined>,
  timeoutMs = 8000,
) {
  const nextActionId = String(action.ActionID ?? actionId(String(action.Action ?? "action")));
  const responsePromise = waitForResponse(socket, nextActionId, timeoutMs);
  socket.write(serializeAction({ ...action, ActionID: nextActionId }));
  const response = await responsePromise;

  if (String(response.Response).toLowerCase() === "error") {
    throw new Error(response.Message || `AMI action ${action.Action} failed.`);
  }

  return response;
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  let socket: net.Socket | null = null;

  // Internal click-to-call (rings ext 102, dials an internal extension). Any staff
  // may use it, but a read-only monitor may not originate calls. App-layer authz only.
  const session = readSession(request);
  if (!session?.u) {
    return NextResponse.json({ success: false, message: "unauthorized" }, { status: 401 });
  }
  if (isReadOnlyMonitor(session)) {
    return NextResponse.json({ success: false, message: "forbidden" }, { status: 403 });
  }

  try {
    if (!amiConfig.password) {
      // Say which variable is missing rather than failing at the AMI login with a
      // blank password, which looks like a PBX fault.
      return NextResponse.json(
        { ok: false, error: "FREEPBX_AMI_PASSWORD is not configured on the server" },
        { status: 500 },
      );
    }

    const body = (await request.json()) as ClickToCallBody;
    const targetExt = sanitizeExtension(String(body.targetExt ?? ""));

    socket = await connectToAmi();

    await sendAmiAction(socket, {
      Action: "Login",
      Username: amiConfig.username,
      Secret: amiConfig.password,
      Events: "off",
    });

    const originateActionId = actionId("internal-click-to-call");
    const originateResponse = await sendAmiAction(
      socket,
      {
        Action: "Originate",
        ActionID: originateActionId,
        Channel: amiConfig.sourceChannel,
        Context: amiConfig.context,
        Exten: targetExt,
        Priority: 1,
        CallerID: `ClickToCall <102>`,
        Timeout: 30000,
        Async: "yes",
        Variable: `MEGAMATRIX_TARGET_EXT=${targetExt}`,
      },
      10000,
    );

    socket.write(
      serializeAction({
        Action: "Logoff",
        ActionID: actionId("logoff"),
      }),
    );

    return NextResponse.json({
      success: true,
      message: `Originate queued. Pick up extension 102 to call ${targetExt}.`,
      call: {
        actionId: originateActionId,
        targetExt,
        channel: amiConfig.sourceChannel,
        context: amiConfig.context,
        response: originateResponse.Response,
        amiMessage: originateResponse.Message,
      },
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown click-to-call error.";
    console.error("[/api/voip/click-to-call]", message);

    return NextResponse.json(
      {
        success: false,
        message,
        durationMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  } finally {
    socket?.end();
    socket?.destroy();
  }
}
