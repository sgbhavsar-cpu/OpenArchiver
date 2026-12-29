import { Router } from 'express';
import { CleanupController } from '../controllers/cleanup.controller';
import { requireAuth } from '../middleware/requireAuth';
import { requirePermission } from '../middleware/requirePermission';
import { AuthService } from '../../services/AuthService';

export const createCleanupRouter = (authService: AuthService): Router => {
	const router = Router();
	const controller = new CleanupController();

	// Rules delete across every mailbox, so scoped delete permissions are not enough.
	router.use(requireAuth(authService));
	router.use(requirePermission('manage', 'all', 'user.requiresSuperAdminRole'));

	router.get('/rules', controller.getRules);
	router.post('/rules', controller.addRule);
	router.delete('/rules/:id', controller.removeRule);
	router.get('/preview', controller.preview);
	router.post('/run', controller.run);

	return router;
};
