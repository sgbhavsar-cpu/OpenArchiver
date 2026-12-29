import type { EmailArrangement, EmailListFilters } from '@open-archiver/types';
import { Request, Response } from 'express';
import { ArchivedEmailService } from '../../services/ArchivedEmailService';
import { UserService } from '../../services/UserService';
import { checkDeletionEnabled } from '../../helpers/deletionGuard';

const ARRANGEMENTS: EmailArrangement[] = [
	'date_desc',
	'date_asc',
	'sender',
	'domain',
	'subject',
	'recipient',
	'recipient_domain',
];

/** Null when a date is malformed: ignoring it would silently widen the result. */
function readFilters(req: Request): EmailListFilters | null {
	const text = (key: string) =>
		typeof req.query[key] === 'string' ? (req.query[key] as string) : undefined;
	const from = text('from') || undefined;
	const to = text('to') || undefined;
	const valid = (d?: string) =>
		d === undefined || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)));
	if (!valid(from) || !valid(to)) return null;
	return {
		sender: text('sender'),
		domain: text('domain'),
		recipient: text('recipient'),
		recipientDomain: text('recipientDomain'),
		from,
		to,
	};
}

export class ArchivedEmailController {
	private userService = new UserService();
	public getArchivedEmails = async (req: Request, res: Response): Promise<Response> => {
		try {
			const { ingestionSourceId } = req.params;
			const page = parseInt(req.query.page as string, 10) || 1;
			const limit = parseInt(req.query.limit as string, 10) || 10;
			const userId = req.user?.sub;

			if (!userId) {
				return res.status(401).json({ message: req.t('errors.unauthorized') });
			}

			const filters = readFilters(req);
			if (!filters) return res.status(400).json({ message: 'Invalid date' });

			const result = await ArchivedEmailService.getArchivedEmails(
				ingestionSourceId,
				page,
				limit,
				userId,
				typeof req.query.folder === 'string' ? req.query.folder : undefined,
				ARRANGEMENTS.find((a) => a === req.query.arrange),
				filters
			);
			return res.status(200).json(result);
		} catch (error) {
			console.error('Get archived emails error:', error);
			return res.status(500).json({ message: req.t('errors.internalServerError') });
		}
	};

	public getSelection = async (req: Request, res: Response): Promise<Response> => {
		try {
			const userId = req.user?.sub;
			if (!userId) {
				return res.status(401).json({ message: req.t('errors.unauthorized') });
			}
			const filters = readFilters(req);
			if (!filters) return res.status(400).json({ message: 'Invalid date' });
			return res
				.status(200)
				.json(
					await ArchivedEmailService.getSelection(
						req.params.ingestionSourceId,
						userId,
						typeof req.query.folder === 'string' ? req.query.folder : undefined,
						ARRANGEMENTS.find((a) => a === req.query.arrange),
						filters
					)
				);
		} catch (error) {
			console.error('Get selection error:', error);
			return res.status(500).json({ message: req.t('errors.internalServerError') });
		}
	};

	public getAnalytics = async (req: Request, res: Response): Promise<Response> => {
		try {
			const userId = req.user?.sub;
			if (!userId) {
				return res.status(401).json({ message: req.t('errors.unauthorized') });
			}
			const filters = readFilters(req);
			if (!filters) return res.status(400).json({ message: 'Invalid date' });
			return res
				.status(200)
				.json(
					await ArchivedEmailService.getAnalytics(
						req.params.ingestionSourceId,
						userId,
						filters
					)
				);
		} catch (error) {
			console.error('Get analytics error:', error);
			return res.status(500).json({ message: req.t('errors.internalServerError') });
		}
	};

	public getFolders = async (req: Request, res: Response): Promise<Response> => {
		try {
			const userId = req.user?.sub;
			if (!userId) {
				return res.status(401).json({ message: req.t('errors.unauthorized') });
			}
			const folders = await ArchivedEmailService.getFolders(
				req.params.ingestionSourceId,
				userId
			);
			return res.status(200).json(folders);
		} catch (error) {
			console.error('Get folders error:', error);
			return res.status(500).json({ message: req.t('errors.internalServerError') });
		}
	};

	public getArchivedEmailById = async (req: Request, res: Response): Promise<Response> => {
		try {
			const { id } = req.params;
			const userId = req.user?.sub;

			if (!userId) {
				return res.status(401).json({ message: req.t('errors.unauthorized') });
			}
			const actor = await this.userService.findById(userId);
			if (!actor) {
				return res.status(401).json({ message: req.t('errors.unauthorized') });
			}

			const email = await ArchivedEmailService.getArchivedEmailById(
				id,
				userId,
				actor,
				req.ip || 'unknown'
			);
			if (!email) {
				return res.status(404).json({ message: req.t('archivedEmail.notFound') });
			}
			return res.status(200).json(email);
		} catch (error) {
			console.error(`Get archived email by id ${req.params.id} error:`, error);
			return res.status(500).json({ message: req.t('errors.internalServerError') });
		}
	};

	public deleteArchivedEmail = async (req: Request, res: Response): Promise<Response> => {
		// Guard: return 400 if deletion is disabled in system settings before touching anything else
		try {
			checkDeletionEnabled();
		} catch (error) {
			return res.status(400).json({
				message: error instanceof Error ? error.message : req.t('errors.deletionDisabled'),
			});
		}

		const { id } = req.params;
		const userId = req.user?.sub;
		if (!userId) {
			return res.status(401).json({ message: req.t('errors.unauthorized') });
		}
		const actor = await this.userService.findById(userId);
		if (!actor) {
			return res.status(401).json({ message: req.t('errors.unauthorized') });
		}

		try {
			await ArchivedEmailService.deleteArchivedEmail(id, actor, req.ip || 'unknown');
			return res.status(204).send();
		} catch (error) {
			console.error(`Delete archived email ${req.params.id} error:`, error);
			if (error instanceof Error) {
				if (error.message === 'Archived email not found') {
					return res.status(404).json({ message: req.t('archivedEmail.notFound') });
				}
				// Retention policy / legal hold blocks are user-facing 400 errors
				if (error.message.startsWith('Deletion blocked by retention policy')) {
					return res.status(400).json({ message: error.message });
				}
				return res.status(500).json({ message: error.message });
			}
			return res.status(500).json({ message: req.t('errors.internalServerError') });
		}
	};
}
