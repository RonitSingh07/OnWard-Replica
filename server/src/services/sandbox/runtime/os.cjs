module.exports = require('./fill.cjs')('os', {
  EOL: '\n', platform: () => 'linux', type: () => 'Linux', arch: () => 'x64', release: () => '6.0.0', homedir: () => '/home/project', tmpdir: () => '/tmp', hostname: () => 'sandbox', cpus: () => [{ model: 'sandbox', speed: 0, times: {} }], totalmem: () => 1e9, freemem: () => 5e8, networkInterfaces: () => ({}), endianness: () => 'LE', availableParallelism: () => 1, userInfo: () => ({ username: 'student', homedir: '/home/project' }), loadavg: () => [0, 0, 0], uptime: () => 1, constants: { signals: {}, errno: {} },
});
