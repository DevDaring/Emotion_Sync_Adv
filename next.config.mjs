/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // The AWS SDK and pg are server-only; keep them external so Next does not
    // try to bundle native/optional deps (e.g. pg-native) into the server build.
    serverComponentsExternalPackages: [
      "pg",
      "@aws-sdk/client-rds-data",
      "@aws-sdk/client-bedrock-runtime",
    ],
  },
};

export default nextConfig;
