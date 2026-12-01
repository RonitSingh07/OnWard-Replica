import * as tasks from '../services/tasks.service.js';
import { storageStatus } from '../store/index.js';

export async function listTasks(req, res) {
  // `permanent`: false when tickets are only kept in files, which a free host wipes on restart.
  res.set('Cache-Control', 'no-store').json({ tasks: await tasks.listTasks(req.user.id), permanent: storageStatus() === 'mongodb' });
}
