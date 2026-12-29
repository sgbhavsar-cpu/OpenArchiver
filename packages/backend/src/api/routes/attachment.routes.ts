import { Router, type Request, type Response } from 'express';
import {
	ATTACHMENT_SORTS,
	ATTACHMENT_TYPES,
	type AttachmentSort,
	type AttachmentType,
} from '@open-archiver/types';
import { requireAuth } from '../middleware/requireAuth';
import { requirePermission } from '../middleware/requirePermission';
import { AuthService } from '../../services/AuthService';
import { UserService } from '../../services/UserService';
import { AttachmentService, type AttachmentQuery } from '../../services/AttachmentService';
import { logger } from '../../config/logger';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The query string as filters, or null when a value is malformed. */
function readQuery(req: Request): AttachmentQuery | null {
	const text = (key: string) =>
		typeof req.query[key] === 'string' && req.query[key] ? String(req.query[key]) : undefined;
	const [source, type, sort, from, to] = ['source', 'type', 'sort', 'from', 'to'].map(text);
	if (source && !UUID.test(source)) return null;
	if (type && !ATTACHMENT_TYPES.includes(type as AttachmentType)) return null;
	if (sort && !ATTACHMENT_SORTS.includes(sort as AttachmentSort)) return null;
	for (const day of [from, to]) {
		if (day && (!DAY.test(day) || Number.isNaN(Date.parse(day)))) return null;
	}
	return {
		sourceId: source,
		type: type as AttachmentType | undefined,
		sort: sort as AttachmentSort | undefined,
		from,
		to,
		q: text('q'),
		domain: typeof req.query.domain === 'string' ? req.query.domain : undefined,
		recipientDomain:
			typeof req.query.recipientDomain === 'string' ? req.query.recipientDomain : undefined,
		minSize: Math.max(0, Number(text('minSize')) || 0),
		maxSize: Math.max(0, Number(text('maxSize')) || 0),
		hideSmallImages: text('hideSmallImages') === 'true',
		page: Math.min(100000, Math.max(1, Number.parseInt(text('page') ?? '', 10) || 1)),
	};
}

export const createAttachmentRouter = (authService: AuthService): Router => {
	const router = Router();
	router.use(requireAuth(authService));

	const handle =
		(run: (req: Request, res: Response) => Promise<unknown>) =>
		async (req: Request, res: Response) => {
			try {
				await run(req, res);
			} catch (error) {
				logger.error({ error }, 'Attachment request failed');
				res.status(500).json({
					message: error instanceof Error ? error.message : req.t('errors.unknown'),
				});
			}
		};

	router.get(
		'/',
		requirePermission('read', 'archive'),
		handle(async (req, res) => {
			const query = readQuery(req);
			if (!query) return res.status(400).json({ message: req.t('search.invalidParam') });
			res.json(await AttachmentService.list(req.user!.sub!, query));
		})
	);

	router.get(
		'/removed',
		requirePermission('read', 'archive'),
		handle(async (req, res) => {
			const query = readQuery(req);
			if (!query) return res.status(400).json({ message: req.t('search.invalidParam') });
			res.json(await AttachmentService.listRemoved(req.user!.sub!, query));
		})
	);

	router.get(
		'/:id/copies',
		requirePermission('manage', 'all', 'user.requiresSuperAdminRole'),
		handle(async (req, res) => {
			if (!UUID.test(req.params.id)) {
				return res.status(400).json({ message: req.t('search.invalidParam') });
			}
			const copies = await AttachmentService.copies(req.params.id);
			if (!copies) return res.status(404).json({ message: req.t('errors.notFound') });
			res.json(copies);
		})
	);

	router.get(
		'/analytics',
		requirePermission('read', 'archive'),
		handle(async (req, res) => {
			const query = readQuery(req);
			if (!query?.sourceId) {
				return res.status(400).json({ message: req.t('search.invalidParam') });
			}
			const { sourceId, from, to, domain, recipientDomain } = query;
			res.json(
				await AttachmentService.analytics(req.user!.sub!, sourceId, {
					from,
					to,
					domain,
					recipientDomain,
				})
			);
		})
	);

	// A file can belong to many mailboxes, so scoped delete permissions are not enough.
	router.delete(
		'/:id',
		requirePermission('manage', 'all', 'user.requiresSuperAdminRole'),
		handle(async (req, res) => {
			if (!UUID.test(req.params.id)) {
				return res.status(400).json({ message: req.t('search.invalidParam') });
			}
			const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
			if (!reason || reason.length > 200) {
				return res.status(400).json({ message: req.t('search.invalidParam') });
			}
			const actor = await new UserService().findById(req.user!.sub!);
			if (!actor) return res.status(401).json({ message: req.t('errors.unauthorized') });
			const emails = await AttachmentService.remove(
				req.params.id,
				actor,
				req.ip || 'unknown',
				reason,
				req.body.allSources === true
			);
			if (emails === null) return res.status(404).json({ message: req.t('errors.notFound') });
			res.json({ emails });
		})
	);

	return router;
};
