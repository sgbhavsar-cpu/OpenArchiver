export type FolderCount = { path: string; count: number };

export type FolderNode = {
	name: string;
	/** Stored folder path, used as the filter value. */
	path: string;
	/** Emails directly in this folder, as Outlook counts them. */
	count: number;
	children: FolderNode[];
};

/** The root folder Outlook gives every PST. It holds nothing and only adds a level. */
const PST_ROOT_NAMES = ['Top of Outlook data file', 'Top of Personal Folders'];

const ORDER = ['Inbox', 'Drafts', 'Sent Items', 'Deleted Items', 'Junk Email', 'Outbox', 'Archive'];

const rank = (name: string) => {
	const index = ORDER.indexOf(name);
	return index === -1 ? ORDER.length : index;
};

export function buildFolderTree(folders: FolderCount[]): FolderNode[] {
	const roots: FolderNode[] = [];

	for (const folder of folders) {
		if (!folder.path) continue;
		let level = roots;
		const parts: string[] = [];
		let node: FolderNode | undefined;
		for (const name of folder.path.split('/')) {
			parts.push(name);
			if (!name) continue;
			node = level.find((n) => n.name === name);
			if (!node) {
				node = { name, path: parts.join('/'), count: 0, children: [] };
				level.push(node);
			}
			level = node.children;
		}
		if (node) node.count += folder.count;
	}

	const sort = (nodes: FolderNode[]) => {
		nodes.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
		nodes.forEach((n) => sort(n.children));
	};
	sort(roots);

	return roots.flatMap((root) =>
		PST_ROOT_NAMES.includes(root.name) && root.count === 0 ? root.children : [root]
	);
}
