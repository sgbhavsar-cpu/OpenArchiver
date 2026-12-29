import { Request, Response } from 'express';
import { CleanupService, InvalidCleanupRuleError } from '../../services/CleanupService';
import { UserService } from '../../services/UserService';
import { checkDeletionEnabled } from '../../helpers/deletionGuard';
import { config } from '../../config';
import { logger } from '../../config/logger';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const asUuid = (value: unknown) =>
	typeof value === 'string' && UUID.test(value) ? value : undefined;

export class CleanupController {
	private userService = new UserService();

	private fail(req: Request, res: Response, error: unknown): Response {
		if (error instanceof InvalidCleanupRuleError) {
			return res.status(400).json({ message: error.message });
		}
		logger.error({ error }, 'Cleanup request failed');
		return res.status(500).json({ message: req.t('errors.internalServerError') });
	}

	public getRules = async (req: Request, res: Response): Promise<Response> => {
		try {
			return res.json({
				rules: await CleanupService.listRules(),
				deletionEnabled: config.app.enableDeletion,
			});
		} catch (error) {
			return this.fail(req, res, error);
		}
	};

	public addRule = async (req: Request, res: Response): Promise<Response> => {
		try {
			await CleanupService.addRule(req.body?.field, req.body?.value);
			return res.status(204).send();
		} catch (error) {
			return this.fail(req, res, error);
		}
	};

	public removeRule = async (req: Request, res: Response): Promise<Response> => {
		try {
			const id = asUuid(req.params.id);
			if (id) await CleanupService.removeRule(id);
			return res.status(204).send();
		} catch (error) {
			return this.fail(req, res, error);
		}
	};

	public preview = async (req: Request, res: Response): Promise<Response> => {
		try {
			// A malformed source id must not widen the scope to every source.
			const sourceId = asUuid(req.query.sourceId);
			if (req.query.sourceId && !sourceId) return res.status(400).json({ message: 'Bad source' });
			return res.json(await CleanupService.preview(sourceId));
		} catch (error) {
			return this.fail(req, res, error);
		}
	};

	public run = async (req: Request, res: Response): Promise<Response> => {
		try {
			checkDeletionEnabled();
		} catch (error) {
			return res.status(400).json({ message: (error as Error).message });
		}
		try {
			const sourceId = asUuid(req.body?.sourceId);
			if (req.body?.sourceId && !sourceId) return res.status(400).json({ message: 'Bad source' });
			const skip = Array.isArray(req.body?.skip)
				? req.body.skip.filter((id: unknown) => asUuid(id))
				: [];
			const actor = req.user?.sub ? await this.userService.findById(req.user.sub) : null;
			if (!actor) return res.status(401).json({ message: req.t('errors.unauthorized') });
			return res.json(
				await CleanupService.runBatch(actor, req.ip || 'unknown', sourceId, skip)
			);
		} catch (error) {
			return this.fail(req, res, error);
		}
	};
}
