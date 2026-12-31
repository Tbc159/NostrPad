# The podcast feed on nsite (NIP-5A)

This is how NostrPad serves a podcast's feed — the only way: the
media-manager's feed is no longer used (its service is «coming soon»).

## Why

A podcast feed is a URL that apps re-read by themselves, and that URL _is_ the
podcast for Apple, Spotify and Podcast Index. Until now the feed was built by
the media-manager on request, so it depended on that service being up and
reachable at a name we control.

[NIP-5A](https://github.com/nostr-protocol/nips/blob/master/5A.md) describes
static sites made of Blossom blobs: a signed manifest (kind 15128 for a key's
root site) maps paths to sha256 hashes, and any gateway serves them at
`https://<npub>.<gateway>/<path>`, checking each blob against its hash. If the
client builds the feed and publishes it there:

- the feed's **content** no longer depends on any single server: any NIP-5A
  gateway serves the same signed bytes;
- no backend is needed to build it.

What NIP-5A does **not** remove is the name in the URL. The gateway's domain is
still in it, and moving away from it is a feed move like any other. Hence the
two options offered to the creator:

| Option        | URL given to apps                      | Cost                                    | Tied to               |
| ------------- | -------------------------------------- | --------------------------------------- | --------------------- |
| A. gateway    | `https://<npub>.nsite.run/feed.xml`    | none                                    | that gateway's domain |
| B. own domain | `https://podcast.example.com/feed.xml` | a reverse proxy on the creator's server | the creator's domain  |

With B the gateway becomes replaceable without telling any app: the proxy can
point at another gateway serving the same manifest. The choice has to be made
**before** the feed is submitted anywhere.

## What the client does

Podcast → Feed (`MediaFeedNsite`, with `useNsiteFeed`):

1. **The address given to the apps** — the gateway's, or a domain of the
   creator's — is saved in the card (10154) as its `feed` tag. A card whose
   feed was never published also takes its `podcast:guid` from that address.
2. **Prepare** reads the key's card (10154), profile (0), every episode (54,
   paged per relay with `requestAllPages`) and current root manifest (15128);
   reads with a `HEAD` the size of each enclosure that does not declare one
   (an import saves it in the episode); builds the feed with
   `buildPodcastFeed`; compares its sha256 with what the manifest serves at
   the chosen path. Nothing is signed.
   **The manifest is read relay by relay** (`readReplaceable`), and only an
   EOSE counts as an answer: a site nobody could read is not a site that does
   not exist, and a manifest built on that mistake would erase it. The
   gateway's relay silent → publishing is blocked; another one silent and no
   site found → the user must confirm there is none.
3. **Compare with the published feed.** The feed the site serves now is read
   from Blossom. Every episode it lists (by GUID) must be in the new one,
   or publishing is blocked: public relays do not always keep podcast
   events, and a feed rebuilt without an episode would make every app drop
   it. Two ways out: **search other relays** and send the very same signed
   events to the write relays, or **restore from the published feed** — a new
   kind 54 per missing episode with the same GUID, date and file.
4. **Upload and sign** puts the XML on the Blossom servers (primary + mirrors),
   checks the hash the server returns, re-reads the manifest with the same rule,
   and signs a new
   15128 that changes only that path — every other path and tag of the
   key's site is kept. It goes to the write relays and to the gateway's relay
   (`NUXT_PUBLIC_NSITE_RELAY`). After the first publication the card gets its
   `podcast:guid` written in, so the show's identity no longer depends on the
   address.
5. **Check** does what a gateway does: manifest from the relays, blob from each
   declared Blossom server, hash compared, feed summarised. The gateway itself
   cannot be read from the browser: its responses carry no CORS headers.

Options: **OP3** (Settings → Download measurement) puts `https://op3.dev/e/`
in front of every enclosure; the GUIDs do not change. There is **no cap** on
the number of episodes; the feed's size is shown, with a warning above 4 MB.
After publishing an episode, NostrPad offers to rebuild the feed at once.

`buildPodcastFeed` (`packages/nostr-core/src/feed/build.ts`) is a port of the
media-manager's `rss_builder.py` and of its selection in `feed_service.py`. The
test `nsite-feed.test.ts` compares its output with the service's own output on
the same events (`fixtures/feed-built-expected.xml`). The deliberate
differences: no `<!-- relays -->` comment (a static file has to be
deterministic), our generator name, English comments.

## nsite.run, as read from its source and probed

- Root sites (`npub1….nsite.run`) and named sites (`<pubkeyB36><d>.nsite.run`).
  No custom domains: the name is parsed from the leftmost label.
- The manifest is looked for on its own relay (`wss://nsite.run`, which takes
  kinds 15128, 35128, 10002, 10063 and 5) and on the author's outbox relays,
  found through kind 10002 on `purplepag.es`, `user.kindpag.es`,
  `relay.damus.io` and `relay.nostr.band`.
- Blobs: its own Blossom first, then the manifest's `server` tags; the hash is
  verified.
- Content type comes from the file extension.
- Non-HTML files are served on a cold cache too (no loading page): 6–9 s on
  the first request, measured on other people's sites.
- `Cache-Control: public, max-age=3600` for non-HTML files: a republished feed
  can take up to an hour to appear.
- It calls itself a reference implementation meant to bootstrap the protocol,
  not the gateway everyone should depend on — one more reason to prefer
  option B for a podcast that matters.

## Open points

- **A domain of one's own** cannot be checked from the browser (no CORS on the
  gateway): the creator opens the address and looks.
- **Enclosure sizes** of files left on an old host without CORS, and not
  declared by an import, go in as `length="0"`, which some apps reject.
- **Static means manual**: after every new episode the feed has to be rebuilt
  and signed again. NostrPad proposes it right after the episode.
