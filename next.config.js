/** @type {import('next').NextConfig} */
const nextConfig = {
  // The browser suite builds into its own folder (e2e/run.mjs sets NEXT_DIST_DIR): its
  // build has the emulator wiring baked in and must never be mistaken for a real one.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  output: 'standalone',
  images: {
    unoptimized: true,
  },
  async redirects() {
    return [
      {
        source: '/',
        destination: '/ricette',
        permanent: true,
      },
    ];
  },
}

module.exports = nextConfig