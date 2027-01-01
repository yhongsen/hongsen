---
name: add-album
description: Add a travel or design album, or a sub-album of an existing one, to the site from a folder of photos - copy and rename the photos, write the page and its gallery YAML, then check it all. Use when the user asks to add, create or set up a new album, sub-album, trip or photo page, e.g. "add an album with the photos in ~/Desktop/peru" or "add Japan 2027 under Japan".
---

# Add an album

How pages, sub-albums and frontmatter work is under "Content" in `CLAUDE.md`. This skill is for new
albums. To add photos to an existing one, follow its file names and run the check in step 5.

## 1. Ask the owner

Look at the photos first, so that you can suggest answers. Then ask for everything that's missing in
one go:

- **The folder with the photos**, if it wasn't given.
- **Where it goes:** a new album, or a sub-album of which one.
- **Title and year(s).** The subtitle is the year or years, e.g. `2017-2025`. Sub-albums of a
  country are numbered: after "Japan IV" comes "Japan V".
- **Date**, which orders sub-albums and `/design`. Any day of the trip will do.
- **Place on `/travel`**, for a new album.
- **Cover.** Travel covers are vertical, 2:3, and also in the gallery. Design covers are 4:5.
- **Share image** for link previews, if it shouldn't be the first horizontal photo. Previews are
  usually horizontal, so suggest a horizontal one.
- **Order of the photos**, or whether to keep the order of the file names.
- **Description.** Its start, about 160 characters, is also the text of link previews.
- **Places**, for the alt texts. Ask by group, e.g. "Where are photos 4 to 9?"

Never make up a place, date or fact, or guess one from how a photo looks. You can fix the grammar of
the owner's text, but show them the change.

## 2. Copy the photos

Existing travel photos are upright JPEGs of about 1 MB, usually 2048 pixels wide or 1600 high. They
have a copyright notice, but no location, date or camera. Gatsby keeps such data in **every** photo
it publishes, not only in share images, so a location in a photo would be public.

From the repo's folder, on a new branch from `master`:

```sh
node .claude/skills/add-album/scripts/album.mjs copy <folder> travel/peru-2026 peru_2026
```

This copies the photos to `content/images/travel/peru-2026/` as `peru_2026-01.jpg` and so on, in the
order of their file names. It also writes `content/galleries/travel/peru-2026.yaml`, without alt
texts. A sub-album's folder and gallery aren't inside its parent's, so use `travel/japan-2027` and
`japan_2027`. A design album would use `design/logo` and `logo`.

If photos have problems, the script lists them and copies nothing. A photo may only have a copyright
notice and technical details, so it also lists ones with a caption or an editing history. Tell the
owner, who has to export those photos again, like the existing ones. Don't fix them yourself.

The owner's folder is only read. Never move, rename, change or delete anything in it.

## 3. Finish the gallery

- Put the entries in the owner's order. The numbers in the file names don't have to follow it.
- Existing alt texts say where a photo was taken, from small to large, e.g. `Stowe, VT`. If the
  owner only knows the area, use that, e.g. `Tokyo`. Design albums use the project's name.
- Comments such as `# Set 1 (Tokyo)` can group the photos. Keep `# Total Photos` right.

## 4. Write the page

Copy the frontmatter of a similar page in `content/pages/`, such as `travel/washington.md` or
`travel/japan/japan-2025.md`. Mind the number of `../`.

- **New album:** give it an `order` that no other album of its type has. To put it between two
  albums without renumbering the others, use a decimal, e.g. `2.5`.
- **Sub-album:** leave out `order`. Its parent's page is shown as "Highlights". Ask whether to
  update the years in the parent's subtitle, and which new photos to add to its gallery, if any.
- **First sub-album of an album:** the parent's own photos become the "Highlights". Ask whether they
  need a sub-album too.
- `subAlbumTitle` is only for a title that's too long for the menu, e.g. "NYC".

## 5. Check it

1. Run `node .claude/skills/add-album/scripts/album.mjs check travel/peru-2026`, or
   `travel/japan/japan-2027` for a sub-album. It checks the page, `order`, cover, alt texts, photos
   and Git LFS, and names the share image.
2. If every photo is vertical and the page has no `shareImage`, the album has no share image. Tell the
   owner. If that's fine, add its
   path to `PAGES_WITHOUT_IMAGE` in `e2e/share-tags.spec.js`.
3. Run `yarn test`.
4. Look at the album, `/travel` or `/design`, and the menu in a browser, on desktop and phone sizes.
   Compare a few photos with their alt texts, and show the owner.

## 6. Commit and push, when asked

- After staging, `git lfs status` has to list every new photo as `LFS`.
- Push once, when everything is final. Every push makes CI download the new photos again, and the
  monthly limit is small. See "Photos in CI" in `CLAUDE.md`.
- `test` then fails on the screenshots that the album changes. "Screenshots" in `CLAUDE.md` says
  which ones, and how to update them once the owner has approved the differences.
- Sub-albums change fewer. The first one of an album changes `menu-desktop`. One of the album in
  `travel-album-desktop`, now China, also changes that image, `travel-album-phone` and
  `lightbox-desktop`. Others change none, unless you edit the parent's page too.
