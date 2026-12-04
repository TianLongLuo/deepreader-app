import { posix } from 'node:path';
import EPub, { SYMBOL_RAW_DATA } from 'epub2';

/** Keep EPUB handling consistent across validation, text extraction, and search. */
export class CompatibleEPub extends EPub {
  override parseManifest(manifest: Parameters<EPub['parseManifest']>[0]): void {
    const item = manifest.item;
    // epub2 expects an array, but the XML parser returns an object for one item.
    super.parseManifest(item && !Array.isArray(item) ? { ...manifest, item: [item] } : manifest);

    const directory = posix.dirname(this.rootFile);
    const entries = new Set(this.zip.names);
    for (const resource of Object.values(this.manifest)) {
      const raw = (resource as typeof resource & { [SYMBOL_RAW_DATA]?: { href?: string } })[SYMBOL_RAW_DATA];
      const href = raw?.href;
      if (typeof href !== 'string' || !href || /^(?:\/|[a-z][a-z\d+.-]*:)/i.test(href)) continue;

      // epub2's prefix check mistakes e.g. OEBPS-Part.xhtml for an already
      // rooted path. Prefer the OPF-relative path when it exists in the ZIP;
      // otherwise keep the legacy path for older already-prefixed books.
      const relative = posix.join(directory, href);
      if (relative === resource.href || relative === '..' || relative.startsWith('../')) continue;
      if (entries.has(relative) || entries.has(decodeArchiveHref(relative))) resource.href = relative;
    }
  }
}

function decodeArchiveHref(href: string) {
  try { return decodeURIComponent(href); }
  catch { return href; }
}
