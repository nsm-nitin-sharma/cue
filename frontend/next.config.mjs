/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  ...(process.env.NEXT_OUTPUT === "export"
    ? { output: "export", images: { unoptimized: true } }
    : process.env.NEXT_STANDALONE === "true"
      ? { output: "standalone" }
      : {}),
};

export default nextConfig;
