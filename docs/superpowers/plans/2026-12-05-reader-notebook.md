# Reader quick tools, trackpad and book notebooks

Text and controls remain distinct. Put four labelled toggles on the revealed book toolbar, reuse the existing learning/flow state, and keep a direct Notion-style writing surface on the right. A notebook is one Markdown page per book per reader, independent of selecting or annotating a passage. Narrow displays use a sheet. No migration, model calls or user text in QA.

- Cover existing formatted EPUB and fixed/text formats in toolbar tests. Show disabled modes honestly rather than changing unrelated preferences.
- Reproduce horizontal wheel navigation in the EPUB iframe. In paginated mode one deliberate horizontal gesture commits one page; inertia, zoom and vertical gestures must not commit more.
- Test document ownership, revision conflicts and a UTF-8 ZIP containing separate Markdown files, including old notes. Offer download from personal library.
- Test Markdown blocks, source mode, checklist, IME, autosave, conflicts and draft recovery. Verify paper and note can be used independently at narrow and wide sizes.
- Run all tests, build and inspect a synthetic book before any scoped release.
