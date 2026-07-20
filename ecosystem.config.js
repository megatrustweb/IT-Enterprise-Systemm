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

  deploy: {
    production: {
      user: "root",
      host: "5.9.246.214",
      ref: "origin/main",
      repo: "https://github.com/dimos2023/IT-Enterprise-System.git",
      path: "/var/www/html/IT-Enterprise-System",
      "post-deploy": "npm install && npm run build && pm2 reload it-enterprise-app --update-env",
    },
  },
};
