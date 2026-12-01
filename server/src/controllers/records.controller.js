import { loadRecord } from '../middleware/storage.js';
import * as recordService from '../services/record.service.js';

export async function getRecord(req, res) {
  await loadRecord(req.params.recordId);
  res.json(recordService.getVerifiedRecord(req.params.recordId));
}

export async function restoreRecord(req, res) {
  await loadRecord(req.valid.body.record.id);
  res.json(recordService.restoreRecord(req.valid.body.record));
}
