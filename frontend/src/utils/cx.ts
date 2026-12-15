/** Join class names, skipping empty / false values (same helper as project-kms). */
export const cx = (...classes: Array<string | false | null | undefined>): string => classes.filter(Boolean).join(' ');
