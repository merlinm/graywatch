/*
 * Where content comes from. Every weapon, armor and item definition carries
 * its source, which is also the first part of its id ("srd51:magic:…").
 * Each source keeps its files in its own folder under content/: srd51/ for
 * the System Reference Document, original/ for what Graywatch makes itself.
 * Content gathered from anywhere else gets a folder and an entry here of its
 * own, with its licence and the notice it asks for.
 */

/**
 * The SRD 5.1 is used under CC-BY-4.0. Show this notice wherever its content
 * is presented.
 */
export const SRD_ATTRIBUTION =
  'This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC, ' +
  'available at https://dnd.wizards.com/resources/systems-reference-document. ' +
  'The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License, ' +
  'available at https://creativecommons.org/licenses/by/4.0/legalcode.';

export interface ContentSource {
  /** The id prefix of everything from this source. */
  id: string;
  name: string;
  license: string;
  /** The notice the licence asks to be shown with the content, if any. */
  attribution?: string;
}

export const SOURCES: readonly ContentSource[] = [
  { id: 'srd51', name: 'SRD 5.1', license: 'CC-BY-4.0', attribution: SRD_ATTRIBUTION },
  { id: 'original', name: 'Original', license: 'Graywatch' },
];

/** The source a content id belongs to: its first part. */
export const sourceOf = (id: string): string => id.slice(0, Math.max(0, id.indexOf(':')));

/** Stamps definitions loaded from one source's folder with that source. */
export function fromSource<T extends { id: string }>(source: string, defs: readonly T[]): (T & { source: string })[] {
  if (!SOURCES.some((s) => s.id === source)) throw new Error(`unknown content source "${source}"`);
  return defs.map((d) => {
    if (sourceOf(d.id) !== source) throw new Error(`"${d.id}" is filed under the source "${source}"`);
    return { ...d, source };
  });
}
