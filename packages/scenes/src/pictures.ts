const files = import.meta.glob<string>('./pictures/*.jpg', { eager: true, import: 'default' });

/** The address of a ready-made scene's picture. Made by "npm run pictures". */
export const pictureOf = (id: string): string => files[`./pictures/${id}.jpg`]!;
