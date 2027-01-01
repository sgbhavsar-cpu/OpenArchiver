import { Router, type Request, type Response } from 'express';
import { requireAuth } from '../middleware/requireAuth';
import { AuthService } from '../../services/AuthService';
import { DeletionJobService } from '../../services/DeletionJobService';
import { checkDeletionEnabled } from '../../helpers/deletionGuard';
import { logger } from '../../config/logger';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_EMAILS = 100_000;

const handle =
	(action: (req: Request, res: Response) => Promise<unknown>) =>
	async (req: Request, res: Response) => {
		try {
			await action(req, res);
		} catch (error) {
			logger.error({ error }, 'Deletion job request failed');
			res.status(500).json({ message: req.t('errors.internalServerError') });
		}
	};

export const createDeletionJobRouter = (authService: AuthService): Router => {
	const router = Router();
	router.use(requireAuth(authService));

	router.get(
		'/',
		handle(async (req, res) => res.json(await DeletionJobService.list(req.user!.sub!)))
	);

	// Which emails may be deleted is decided per email, by the caller's delete rules.
	router.post(
		'/',
		handle(async (req, res) => {
			try {
				checkDeletionEnabled();
			} catch (error) {
				return res.status(400).json({ message: (error as Error).message });
			}
			const { ids, label } = req.body ?? {};
			if (
				!Array.isArray(ids) ||
				!ids.length ||
				ids.length > MAX_EMAILS ||
				!ids.every((id) => typeof id === 'string' && UUID.test(id)) ||
				typeof label !== 'string'
			) {
				return res.status(400).json({ message: req.t('search.invalidParam') });
			}
			const allowed = await DeletionJobService.deletable(req.user!.sub!, ids);
			if (!allowed.length) {
				return res.status(403).json({ message: req.t('errors.noPermissionToAction') });
			}
			res.status(202).json(
				await DeletionJobService.create(
					req.user!.sub!,
					req.ip || 'unknown',
					label.slice(0, 200),
					allowed
				)
			);
		})
	);

	router.delete(
		'/:id',
		handle(async (req, res) => {
			const id = String(req.params.id);
			if (UUID.test(id)) await DeletionJobService.stopOrDismiss(req.user!.sub!, id);
			res.status(204).send();
		})
	);

	return router;
};
