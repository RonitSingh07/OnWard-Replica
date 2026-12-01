import * as discovery from '../services/discovery/discovery.service.js';

export async function getDiscovery(req, res) {
  res.set('Cache-Control', 'no-store').json(await discovery.getDiscovery(req.valid.query));
}

export async function startDiscovery(req, res) {
  await discovery.startDiscovery(req.valid.body);
  res.status(202).json(await discovery.getDiscovery(req.valid.body));
}
