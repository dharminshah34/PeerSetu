# PeerSetu application map

The website runs directly from static files. Serve the project root over HTTP. There is no build step. Opening the HTML by double-clicking it can prevent module loading. The normal app uses the configured Supabase project, including when served locally. Use fictional fixtures for isolated tests.

## Startup

`index.html` loads `app.js` as a module. It connects each feature once, restores the session, loads accessible data and restores the URL. Session changes reload data after the authentication callback returns. Keep one Supabase client, one notification inbox and one Messenger instance per page.

Features import shared helpers directly. The entry point supplies callbacks between features to avoid circular imports. Some callbacks refer to features created later during startup. Call those from events or after setup, never synchronously during initialisation.

## Where to make changes

| Files in src | Responsibility |
| --- | --- |
| core.mjs, data.mjs | Shared state, client, allowed public fields and data loading |
| auth.mjs | Session, sign-in, sign-up and onboarding |
| navigation.mjs, links.mjs, share.mjs | Browser history, canonical addresses and sharing controls |
| feed.mjs, preferences.mjs | Feed presentation, subjects, filters and stored preferences |
| posts.mjs, reactions.mjs | Composer, post actions, answers and reaction controls |
| profile.mjs, dates.mjs, education.mjs, cv.mjs | Profile presentation, editing, work verification, dates, qualifications and CV helpers |
| network.mjs, search.mjs | Connection lists, visibility settings, follow actions and global search |
| inbox.mjs, messenger.mjs | Notifications and private conversations |
| ui.mjs | Escaping, avatars, display dates, file reading and status messages |

The existing `community.mjs` at the root still owns the subject list, matching, reaction compatibility and browser ranking. Technical and General Discover use src/discover.mjs to score loaded posts by subject match, distinct participants and publication age. The first subject is primary. The optional exact filter uses the interests=only URL parameter. Saved posts and profession mapping are pending. The matching reaction and report tables must be installed before release. Before replacing the feed query, separate profile activity and search from the loaded post list so a single page of results cannot truncate them.

## Verification and publication

Run `node --test tests/modules.test.mjs` with Node 24. The tests substitute a local client, use no credentials and make no database requests. Check guest and member sessions, direct links, history, post actions, notifications and Messenger with test data before release.

Deploy the full `src/` folder with the entry point, HTML and root community module. Serve .mjs files as JavaScript. Refresh cached dependencies together. The working copy also contains navigation, sharing and reaction changes that were pending before the split. Review those together before publishing.
