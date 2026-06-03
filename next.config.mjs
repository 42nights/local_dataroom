/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["pdfjs-dist"],
  // pdfjs loads its worker via a DYNAMIC import, which Next's file tracer
  // misses — force the worker into the upload function bundle so PDF parsing
  // works on Vercel's serverless filesystem.
  outputFileTracingIncludes: {
    "/api/upload": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
  },
  turbopack: {},
};

export default nextConfig;
