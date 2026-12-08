/**
 * Static Exports in Next.js
 *
 * 1. Set `isStaticExport = true` in `next.config.{mjs|ts}`.
 * 2. This allows `generateStaticParams()` to pre-render dynamic routes at build time.
 *
 * For more details, see:
 * https://nextjs.org/docs/app/building-your-application/deploying/static-exports
 *
 * NOTE: Remove all "generateStaticParams()" functions if not using static exports.
 */
const isStaticExport = false;

// ----------------------------------------------------------------------

const nextConfig = {
  // Утаснаас (ижил Wi-Fi) хөгжүүлэлтийн серверт хандахыг зөвшөөрнө
  allowedDevOrigins: ['192.168.1.11', '192.168.1.*'],
  // "X-Powered-By: Next.js" толгойг нуух
  poweredByHeader: false,
  // Хамгаалалтын толгойнууд: бусад сайт манай сайтыг iframe-д оруулж чадахгүй, гэх мэт
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
        ],
      },
    ];
  },
  // Үндсэн хаяг шууд 444 Кино руу
  async redirects() {
    return [
      { source: '/', destination: '/drama/', permanent: false },
      // Messenger-ээр илгээх богино холбоос: /claim/<код>
      { source: '/claim/:code', destination: '/drama/claim/:code/', permanent: false },
    ];
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'res.cloudinary.com' },
      { protocol: 'https', hostname: 'api-dev-minimal-v700.pages.dev' },
    ],
  },
  trailingSlash: true,
  output: isStaticExport ? 'export' : undefined,
  env: {
    BUILD_STATIC_EXPORT: JSON.stringify(isStaticExport),
  },
  // Without --turbopack (next dev)
  webpack(config, { isServer }) {
    config.module.rules.push({
      test: /\.svg$/,
      use: ['@svgr/webpack'],
    });

    config.resolve.alias['onnxruntime-web/webgpu'] = false;
    if (isServer) {
      config.externals = [...(config.externals || []), 'onnxruntime-web', 'onnxruntime-web/webgpu'];
    }

    return config;
  },
  // With --turbopack (next dev --turbopack)
  turbopack: {
    rules: {
      '*.svg': {
        loaders: ['@svgr/webpack'],
        as: '*.js',
      },
    },
  },
};

export default nextConfig;
