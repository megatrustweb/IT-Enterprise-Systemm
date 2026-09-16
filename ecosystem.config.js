module.exports = {
  apps: [
    {
      name: "it-enterprise-app",
      script: "node_modules/next/dist/bin/next",
      args: "start",
      cwd: "/var/www/html/IT-Enterprise-System",
      instances: 1,
      autorestart: true,
      watch: false,
      env: {
        NODE_ENV: "production",
        PORT: 3000,
        CRM_DB_HOST: "5.9.246.221",
        CRM_DB_PORT: 3306,
        CRM_DB_USER: "suitecrm_user",
        CRM_DB_PASS: "SuiteUserSecurePass2026",
        CRM_DB_NAME: "suitecrm",
        EVOLUTION_API_BASE: "http://5.9.246.221:8080",
        EVOLUTION_API_KEY: "MegaTrustGlobalToken2026",
        EVOLUTION_INSTANCE: "MegaCRM",
      },
    },
  ],
  // No `deploy` block on purpose.
  //
  // Deployment does not go through `pm2 deploy`. It is .github/workflows/deploy.yml
  // (manual run from the Actions tab), which SSHes in and resets the live checkout
  // at /var/www/html/IT-Enterprise-System to origin/main.
  //
  // The block that used to be here was dead and actively misleading: it pointed at
  // 5.9.246.214 (nothing runs there — production is 5.9.246.221), pulled origin/main
  // over HTTPS on a private repo, and used a releases/current layout that does not
  // match how the app is laid out on the server. Running it would have broken more
  // than it deployed. If pm2 deploy is ever wanted, set it up against a fresh path.
};
