import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Toutes les pages de l'application dépendent de l'utilisateur connecté :
  // on reste sur le rendu dynamique classique (plus simple et prévisible).
  cacheComponents: false,
  experimental: {
    // Réseau instable sur chantier : navigations et enregistrements en attente
    // sont rejoués automatiquement au retour du réseau.
    useOffline: true,
    // Photos et PDF des grilles fournisseurs (réduits dans le navigateur ; 4 Mo au total).
    serverActions: { bodySizeLimit: "5mb" },
  },
  // PGlite (base de développement) ne doit pas être empaqueté.
  serverExternalPackages: ["@electric-sql/pglite"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=()" },
          // Force HTTPS pendant 2 ans (le navigateur refuse ensuite toute connexion en clair).
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          // Dernier filet si une faille XSS passait : limite d'où le code et les données peuvent venir,
          // interdit l'intégration dans une iframe, et empêche l'envoi de données vers un autre domaine.
          // 'unsafe-inline' reste nécessaire (petit script de démarrage + styles en ligne) ; une version
          // à nonce, sans 'unsafe-inline', est notée comme durcissement futur dans le rapport.
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob:",
              "font-src 'self'",
              "connect-src 'self'",
              "worker-src 'self'",
              "manifest-src 'self'",
              "frame-ancestors 'none'",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
