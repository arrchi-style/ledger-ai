const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { join } = require('path');
const nodeExternals = require('webpack-node-externals');

// node_modules stay external (required at run time), except @nestjs/*: Nest 12 ships only as ES
// modules, and the Vercel function loader cannot require() an ES module, so webpack bundles them.
// Optional Nest packages that are not installed (microservices, websockets) stay external: Nest
// requires them only when used.
const isInstalled = (request) => {
  try {
    require.resolve(request);
    return true;
  } catch {
    return false;
  }
};
const bundleNest = (request) =>
  request.startsWith('@nestjs/') && isInstalled(request);
const optionalPackage = ({ request }, callback) =>
  /^@(nestjs|fastify)\//.test(request) && !isInstalled(request)
    ? callback(null, `commonjs ${request}`)
    : callback();

module.exports = {
  output: {
    path: join(__dirname, '../../dist/apps/api'),
    clean: true,
    // serverless.js exports its handler for the Vercel function (api/index.js) to require.
    library: { type: 'commonjs2' },
    ...(process.env.NODE_ENV !== 'production' && {
      devtoolModuleFilenameTemplate: '[absolute-resource-path]',
    }),
  },
  externals: [
    optionalPackage,
    nodeExternals({
      modulesDir: join(__dirname, '../../node_modules'),
      allowlist: [bundleNest],
    }),
  ],
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.ts',
      additionalEntryPoints: [
        { entryName: 'serverless', entryPath: './src/serverless.ts' },
      ],
      tsConfig: './tsconfig.app.json',
      assets: ['./src/assets'],
      optimization: false,
      outputHashing: 'none',
      externalDependencies: 'none',
      mergeExternals: true,
      generatePackageJson: true,
      sourceMap: true,
    }),
  ],
};
