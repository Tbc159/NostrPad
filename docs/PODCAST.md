# Podcasts on Nostr (NIP-F4): the client's guide

What the client can do today with kinds 54, 10154 and 10064, and how the six
cases that actually matter behave: publishing a podcast or an episode of your
own, publishing one that is not yours, doing it on behalf of a third party,
and — the case the protocol does not provide for — transferring ownership.

This is not a step-by-step tutorial about buttons: the UI itself covers that,
explaining every choice where the choice is made. This document is for
whoever needs to understand **how the pieces fit together**, and where they
stop fitting.

## The model: why a podcast is a key

NIP-F4 has no concept of a "show" separate from a Nostr identity: **every
podcast is a key pair of its own**. Publishing an episode with your personal
identity means that identity _becomes_ the podcast — there is no intermediate
layer, there is no "published on behalf of" field. Whoever signs the event
is, as far as the protocol is concerned, the author.

That design choice has a consequence that runs through the rest of this
document: **everything that looks like "running a podcast together with other
people" or "handing it over" is a signing problem**, not a data problem. The
question to ask, in every use case, is always the same: _which key must appear
as the `pubkey` on the event, and how do we get that key to be the signer?_

## The three kinds

| Kind      | NIP-F4 name         | Class               | What it says                                                                                      | File                                                                    |
| --------- | ------------------- | ------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **54**    | podcast episode     | regular (immutable) | one episode: title, description, image, one or more `audio` sources (url + MIME, **not** `imeta`) | [`podcast.ts`](../packages/nostr-core/src/kinds/definitions/podcast.ts) |
| **10154** | podcast card        | replaceable         | the _show_ card: title, description, image, websites, declared authors (`p` with a role)          | same file                                                               |
| **10064** | podcasts you author | replaceable         | published by the **author**, on **their** key: lists the shows they claim to work on              | same file                                                               |

10154 and 10064 are the two halves of the same corroboration: 10154 says
_"these are my authors"_, 10064 says _"I work on this show"_. NIP-F4 says so
explicitly — a podcast can attribute anyone it likes in its `p` tags, so that
list alone proves nothing; it is the 10064, published by the author on their
own key, that gives independent corroboration.

Three constraints the client enforces, worth knowing before reading the use
cases:

- **description and image are mandatory**, both for the episode and for the
  card — NIP-F4 does not require them to the letter, but without them there is
  nothing for a podcast player to show, and the client asks for them rather
  than letting the error come back from a relay.
- **audio is declared with the `audio` tag, not with `imeta`**: no hash, no
  size. A listener cannot verify that the file is the one that was published —
  the specification wants it that way, and the client says so on the page
  instead of silently correcting it. NostrPad adds two elements of its own
  after the MIME type, which other clients ignore: the size, for the feed's
  enclosure, and the file's name, because on Blossom the address is a hash. A
  name without a size leaves the size empty:
  `["audio", "<url>", "audio/mpeg", "", "episode-1.mp3"]`.
- **an episode is not editable**: kind 54 is a regular event, so a change is a
  new one with the same `podcast:item:guid` and the same `published_at`. The
  feed keeps the newest of each GUID, and a deletion request (NIP-09) goes out
  for the old ones. _Podcast → Episodes_ → the episode does it, and then the
  feed has to be published again for the apps to see it.
- **10154 and 10064 always go to every write relay**, whatever strategy you
  picked in the settings — unlike notes. A podcast player reads from a relay
  of its own and does not ask the client where it published: if the card ends
  up on a single relay, then for anyone reading from another relay the podcast
  simply does not exist. The rule lives in the core
  (`strategiaPerKind`, [`relays/publish.ts`](../packages/nostr-core/src/relays/publish.ts))
  and holds for the profile and the other lists too.

## Where it happens, in the client

Everything lives in the **Podcast** section, one tab per job.

| What                                        | Page                                                 | Kind involved                   |
| ------------------------------------------- | ---------------------------------------------------- | ------------------------------- |
| The key the podcast lives on, the show card | _Podcast → Show_                                     | 10154                           |
| "I am an author of this podcast"            | _Podcast → Show_ (right column)                      | 10064                           |
| Uploading and publishing an episode         | _Podcast → Episodes → New episode_                   | 54                              |
| Published episodes, editing one, its files  | _Podcast → Episodes_, then the episode               | 54 (+ 5 for the old version)    |
| Episode drafts left half-finished           | _Podcast → Episodes_ (below the list)                | 54                              |
| The RSS feed, its address, OP3              | _Podcast → Feed_                                     | 15128 (NIP-5A), from 54 + 10154 |
| What each platform still needs              | _Podcast → Distribution_                             | reads 10154 and 54              |
| Moving a podcast from another host          | _Podcast → Import_                                   | 10154, 54                       |
| Pre-processing audio (silences, levelling)  | _Media → Audio_ — coming soon                        | —                               |
| Signing through another identity            | _Podcast → Show_, _Tools → Signatures_ — coming soon | any delegable kind              |

## Two ways to have another key sign

Every use case involving more than one identity goes through one of these two
mechanisms. They are not interchangeable: they solve different situations.

> **In NostrPad beta, NIP-46 delegation is shown but «coming soon»**: the
> code below stays, the interface does not use it yet. The exportable proposal
> works.

|                        | Exportable proposal                                                                                                                                                   | NIP-46 delegation                                                                                                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Model**              | A JSON file: the form data plus descriptors of files already on Blossom. It is not an event, it is not signed.                                                        | A real remote _bunker_: whoever holds the key opens a session listening on a meeting relay.                                                                                                           |
| **Timing**             | Asynchronous: you download it, deliver it over any channel (email, chat), and import it whenever.                                                                     | Synchronous: the one asking for the signature and the one granting it must both have the client open at the same time (the request expires after 3 minutes).                                          |
| **Who actually signs** | Whoever **imports** the JSON: they rebuild from the form what they can see and sign with their own session. They never receive an event pre-packaged by someone else. | Whoever holds the key, from the _desk_ — approving or refusing each request, event by event.                                                                                                          |
| **Which kinds**        | Only **54** (episode): `esportaProposta` / `importaProposta` live in _Podcast → Episodes → New episode_.                                                              | The ones chosen at the desk. 54 and 10154 by default ([`KIND_RICHIESTI`](../apps/web/app/stores/deleghe.ts), [`KIND_PREDEFINITI`](../apps/web/app/stores/banco.ts)).                                  |
| **Revocable**          | N/A — it is a file, not a permission.                                                                                                                                 | Yes: the key holder closes the desk or stops approving from then on.                                                                                                                                  |
| **Files**              | [`episodes/index.ts`](../packages/nostr-core/src/episodes/index.ts) (`BozzaEpisodio`), UI in [`CaricaMedia.vue`](../apps/web/app/components/media/CaricaMedia.vue)    | [`signers/{bunker,delegation}.ts`](../packages/nostr-core/src/signers/), UI in [`signatures.vue`](../apps/web/app/pages/tools/signatures.vue), [`stores/{banco,deleghe}.ts`](../apps/web/app/stores/) |

Note the row that is missing: **there is no exportable proposal for 10154**.
Updating the card of a podcast you do not own is possible _only_ by
delegation, never asynchronously. It is listed at the end, among the things
not covered.

---

## Case 1 — Publishing a podcast of my own

The simplest shape: the show card on your own identity.

```mermaid
sequenceDiagram
    actor Me
    participant Client
    participant Blossom
    participant RelayA as Relay A
    participant RelayB as Relay B

    Me->>Client: Podcast -> Show: title, description
    opt cover not uploaded yet
        Me->>Client: "Upload an image"
        Client->>Blossom: PUT /upload
        Blossom-->>Client: URL
    end
    Me->>Client: "Compose event"
    Note over Client: podcastMetadataDefinition.build() -> kind 10154
    Me->>Client: "Sign and publish"
    Client->>Client: signs with the active key
    par 10154 always goes to every relay
        Client->>RelayA: EVENT kind 10154
        RelayA-->>Client: OK
    and
        Client->>RelayB: EVENT kind 10154
        RelayB-->>Client: OK
    end
```

Publishing again (`Compose event` once more, with different data)
**replaces** the previous version: 10154 is replaceable, it does not pile up.

## Case 2 — Publishing an episode of my own

The whole path, with audio pre-processing as an optional but integrated step:
the processed audio arrives in the right place without downloading and
re-uploading it by hand.

```mermaid
sequenceDiagram
    actor Me
    participant Client
    participant AudioService as Audio service
    participant Blossom
    participant RelayA as Relay A
    participant RelayB as Relay B

    Me->>Client: Media -> Audio: pick the file, "Start processing"
    Client->>AudioService: upload + job (silences, then levelling)
    AudioService-->>Client: processed file
    Me->>Client: "Publish as a podcast"
    Note over Client: the file is handed in memory to Media/Podcast (stores/consegna.ts)
    Me->>Client: title, description, "Upload to Blossom"
    Client->>Blossom: PUT /upload (audio)
    Blossom-->>Client: URL, sha256
    Me->>Client: "Compose event" -> "Sign and publish"
    Note over Client: podcastEpisodeDefinition.build() -> kind 54, "audio" tag
    par 54 always goes to every relay
        Client->>RelayA: EVENT kind 54
        RelayA-->>Client: OK
    and
        Client->>RelayB: EVENT kind 54
        RelayB-->>Client: OK
    end
```

You can also start straight from _Podcast → Episodes → New episode_ with a
file that is already ready. And at any point before "Compose event",
**"Save as draft"** puts the work away — useful when a piece is still
missing, typically the episode image.

## Case 3 — Publishing someone else's podcast

"Someone else's" here means: the card (10154) has to go out with the `pubkey`
of an identity whose private key I do **not** hold. The only way the client
offers is NIP-46 delegation — there is no exportable proposal for this kind.

```mermaid
sequenceDiagram
    actor Holder as The podcast key holder
    actor Me as Delegated operator
    participant DeskClient as The holder's client
    participant MeetRelay as NIP-46 relay
    participant MyClient as My client
    participant Relay as Publishing relay

    Holder->>DeskClient: Signatures -> "I sign for others" -> kind 10154 among the allowed -> "Open the desk"
    DeskClient-->>Holder: bunker://... address (contains a secret)
    Holder-->>Me: hands over the bunker:// through a private channel
    Me->>MyClient: Signatures -> "I ask another identity to sign" (expected npub + bunker://)
    MyClient->>MeetRelay: connects, checks get_public_key == expected npub
    MeetRelay-->>MyClient: connected
    Me->>MyClient: Profile -> Podcast -> "Who signs": pick the delegation
    Note over MyClient: the form reloads with the EXISTING 10154 card<br/>of that key, not with mine
    Me->>MyClient: edit, "Ask for the signature and publish"
    MyClient->>MeetRelay: signature request (kind 10154)
    MeetRelay->>DeskClient: forwards the request
    DeskClient-->>Holder: "To approve": title + the template's JSON
    Holder->>DeskClient: "Sign"
    DeskClient->>MeetRelay: signed event
    MeetRelay-->>MyClient: signed event received
    MyClient->>Relay: EVENT kind 10154 (pubkey = the podcast's)
```

One detail that matters: choosing the delegation in _Podcast → Show_ (coming soon), the
form **does not start empty and does not start from my profile** — it goes
looking on the relays for the last card published by that key
(`perCoordinata(10154, undefined, pubkeyDelegata)`) and loads it for editing.
If that key has no card yet, the form is empty and the first publication
creates it.

## Case 4 — Publishing someone else's episode

The same question as case 3, applied to kind 54. Here, though, the
asynchronous path also exists, and that is the one shown: whoever prepares the
episode does not have to be online at the same time as the key holder.

```mermaid
sequenceDiagram
    actor Preparer as Me
    participant MyClient as My client
    participant Blossom
    actor Holder as The podcast key holder
    participant TheirClient as Their client
    participant Relay

    Preparer->>MyClient: Media -> Podcast: audio file, title, description
    MyClient->>Blossom: PUT /upload
    Blossom-->>MyClient: URL, sha256
    Preparer->>MyClient: "Prepare for another identity" (the podcast's npub, optional)
    MyClient-->>Preparer: downloads proposta-episodio-*.json
    Preparer-->>Holder: delivers the file (email, chat: no protocol involved)
    Holder->>TheirClient: Media -> Podcast -> "Import it"
    TheirClient->>TheirClient: reads the JSON, fills the form
    Note over TheirClient: warns if the expected npub in the file != their own key
    opt wants the bytes under their own key too
        TheirClient->>Blossom: PUT /mirror (same sha256, another host)
    end
    Holder->>TheirClient: checks, "Compose event" -> "Sign and publish"
    Note over TheirClient: signs with THEIR OWN key (the podcast's)
    TheirClient->>Relay: EVENT kind 54 (pubkey = the podcast's)
```

The synchronous alternative exists and is, in outline, identical to case 3:
from _Podcast → Episodes → New episode_, with an active delegation (coming soon), the "Who signs" field
appears and the button becomes "Ask for the signature and publish". You pick
one or the other depending on whether the key holder is reachable at the same
moment.

## Case 5 — Publishing someone else's episode on behalf of someone else

Here there are **three** actors: whoever provides the material (a person who
may not use this client at all — a guest who emails an audio file), whoever
uploads and packages it, and whoever holds the podcast key and signs.
Technically it is the same mechanism as case 4; the difference is that
"prepares" and "wants it published" are two different people.

```mermaid
sequenceDiagram
    actor Requester as Person B
    actor Operator as Me
    participant MyClient as My client
    participant Blossom
    actor Holder as The podcast key holder
    participant TheirClient as Their client
    participant Relay

    Requester-->>Operator: audio file and notes, over any channel
    Operator->>MyClient: Media -> Podcast: upload, title, description
    MyClient->>Blossom: PUT /upload
    Blossom-->>MyClient: URL, sha256
    Operator->>MyClient: "Prepare for another identity" (the podcast's npub)
    Note over MyClient: preparataDa = MY npub (whoever packaged it).<br/>The link to B stays informal: it does not enter the signed event.
    MyClient-->>Operator: proposta-episodio-*.json
    Operator-->>Holder: delivers the proposal
    Holder->>TheirClient: "Import it", checks, "Sign and publish"
    TheirClient->>Relay: EVENT kind 54 (pubkey = the podcast's; no reference to B)
```

**Being straight about something that matters**: the proposal's `preparataDa`
field is informational and local — it lives in the JSON file, not in the
published event, and it records who _packaged_ the proposal (the operator),
not who _provided_ the original content (Person B). If credit to B has to
appear somewhere verifiable, the only place the protocol offers is inside the
episode's own content (the `content`, in Markdown) or, if B works on the show
regularly, as an author in the 10154 — corroborated by their 10064. There is
no automatic way to say "published by X on behalf of Y" on Nostr, because an
event has exactly one `pubkey`.

## Case 6 — Transferring ownership of a podcast

Here the honest answer is: **NIP-F4 does not provide for it**, because there
is nothing to transfer at the data level — the podcast _is_ the key, and a key
is either yours or it is not. There is no "ownership changed" event, nor a
"moved to" tag as there is for other uses on Nostr. The client cannot invent a
mechanism the protocol does not have; it can only be clear about the three
real paths, and what each one costs.

| Option                                         | What happens                                                                          | Reversible                                                                                                                | RSS feed continuity                               | When it makes sense                                                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Handing over the nsec**                      | The new owner receives the private key and publishes as if it had always been theirs  | **No.** Whoever held it before _can always_ publish with that key again: handing it over does not revoke it, it copies it | Total — same npub, same feed, same `podcast:guid` | Complete trust and a final exit by whoever is handing over                                                                                       |
| **NIP-46 delegation** (what the client offers) | The old owner keeps the key and grants a signing delegation to whoever operates       | **Yes** — they close the desk or stop approving whenever they want                                                        | Total                                             | This is an _operational_ handover, not a real transfer. The right case when the owner wants to stay responsible but no longer run the day to day |
| **Key rotation**                               | A new identity is born; as far as the protocol is concerned it is a different podcast | There is no "going back": it is a choice, not a rollback                                                                  | **None, automatically**                           | A deliberate clean break, or an old key that has been compromised                                                                                |

Rotation is the option with the least obvious consequences, because this
client's RSS feed is **tied to the npub** (`/v0/feed/{npub}.xml`,
[`urlFeedPodcast`](../packages/nostr-core/src/feed/index.ts)): changing key
changes the feed address, and none of the external directories learns that by
itself.

```mermaid
sequenceDiagram
    actor Old as Owner A
    actor New as New owner B
    participant Relay
    participant FeedService as Feed service
    participant Fountain as External app

    Note over Old,New: No NIP-F4 "transfer" event: the podcast is the key itself.
    Old->>Relay: last kind 10154 on key A: announcement of the change + B's npub, by hand
    New->>Relay: kind 10154 on key B (a NEW podcast, to the protocol)
    New->>Relay: subsequent kind 54, signed with key B
    Note over FeedService: /v0/feed/{npub}.xml is per key:<br/>A and B have TWO distinct feeds, with TWO distinct podcast:guid
    Fountain->>FeedService: re-reads /v0/feed/npub-A.xml (the one submitted to Podcast Index)
    FeedService-->>Fountain: A's channel, no episodes after the change
    Note over Fountain: whoever follows A's feed does not see B's episodes,<br/>until someone submits B's feed to Podcast Index
```

With no standard tag for the announcement, the practical way is to put it by
hand in the `description` of A's final 10154 and in a kind 1 that links to it:
it is a convention, not a mechanism — and whoever does it should be told, not
left to find out when the listeners disappear.

---

## The RSS feed: the same story seen from outside Nostr

The feed (_Podcast → Feed_) is not a seventh use case: it is a **read-only
projection** of a key's kind 54 and 10154 events. NostrPad builds it in the
browser and publishes it as a static file on the key's NIP-5A site, where any
gateway serves it — see [NSITE.md](NSITE.md). It is worth repeating here
because all six cases above are its source: **whichever identity publishes the
episode or the card, it ends up in the same feed**, the one of the npub that
appears as the `pubkey` on the event. The feed neither knows nor cares _how_
that event was composed; it only knows whose signature is on it.

A static feed is rebuilt from what the relays return at that moment, and
public relays do not always keep podcast events. So before republishing,
NostrPad compares the new feed with the one the site serves, by episode GUID,
and **blocks the publication if an episode would disappear**: the missing ones
can be searched on other relays (the same signed events are copied back) or
restored from the published feed (a new kind 54 with the same GUID, date and
file). After a new episode NostrPad offers to rebuild the feed at once.

## Stable address and moving from another host

A podcast that already lives elsewhere — Spotify for Creators, Anchor,
Buzzsprout — has listeners, a place in every directory, Lightning splits and
comments attached to it. Moving it to NostrPad must not cost any of that. The apps
only see the feed, so the question is narrow: **after the old host's redirect,
does the new feed look like the same podcast, with the same episodes?** Three
things decide it, and the client now writes all three into the events.

### What makes it the same podcast

- **The show's identity, `podcast:guid`.** Podcast Index, and through it
  Fountain, Podverse and the others, knows a show by this UUID. Podcasting 2.0
  says it is computed once, from the first feed's address, and **inherited by
  every later host**. An old feed that does not declare one still has one: the
  UUIDv5 of its address, which is what the import computes (from the address
  the feed declares for itself, falling back to the one it was read from).
  NostrPad writes it on the 10154 as a NIP-73 identifier and never recomputes it.
- **The episodes' GUIDs.** Apple documents that it matches episodes by GUID:
  change it and the episode appears twice, with its statistics reset. NostrPad's
  feed used the event id as the GUID; an imported episode now carries its
  original GUID as a NIP-73 identifier, and the feed uses that.
- **The original dates.** `created_at` is the moment of signing, which for an
  import is today. The original date goes in `published_at` (as NIP-23 and
  NIP-71 do), and the feed uses it for `<pubDate>` and for the order.

### The tags NostrPad adds to NIP-F4

NIP-F4 has no field for any of this. These are NostrPad's conventions, read by
its own feed builder (`buildPodcastFeed`), by the external service's (Prompt K
in [`doc/api-to-build.md`](../doc/api-to-build.md)) and by any client that
wants them.

| Tag                                                                                   | On           | Feed element                                           |
| ------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------ |
| `["i", "podcast:item:guid:<guid>"]` + `["k", "podcast:item:guid"]`                    | 54           | `<guid>` (NIP-73)                                      |
| `["i", "podcast:guid:<uuid>"]` + `["k", "podcast:guid"]`                              | 10154        | `<podcast:guid>` (NIP-73)                              |
| `["published_at", "<unix>"]`                                                          | 54           | `<pubDate>` and the order                              |
| `["audio", "<url>", "<mime>", "<bytes>"]`                                             | 54           | `<enclosure length>`                                   |
| `["season", "<n>"]`, `["episode", "<n>"]`, `["episode-type", "full\|trailer\|bonus"]` | 54           | `itunes:` and `podcast:` season, episode, episodeType  |
| `["transcript", "<url>", "<mime>"]`, `["chapters", "<url>", "<mime>"]`                | 54           | `<podcast:transcript>`, `<podcast:chapters>`           |
| `["feed", "<url>"]`                                                                   | 10154        | `<atom:link rel="self">`, `<itunes:new-feed-url>`      |
| `["author", "<name>"]`, `["type", "episodic\|serial"]`                                | 10154        | `<itunes:author>`, `<itunes:type>`                     |
| `["value", …]`, `["value-recipient", …]`                                              | 54 and 10154 | `<podcast:value>` with its `<podcast:valueRecipient>`s |
| `["person", "<name>", "<role>", "<group>", "<img>", "<href>"]`                        | 54 and 10154 | `<podcast:person>`                                     |
| `["funding", "<url>", "<text>"]`                                                      | 10154        | `<podcast:funding>`                                    |

Positional tags drop their empty trailing values. The definitions are in
[`podcast.ts`](../packages/nostr-core/src/kinds/definitions/podcast.ts) and
[`podcast-extra.ts`](../packages/nostr-core/src/kinds/podcast-extra.ts).

### The stable address

Once an app has subscribed, the feed's URL **is** the podcast. Moving it again
means another redirect, kept for weeks, and a static feed cannot redirect by
itself. So the address is chosen in _Podcast → Feed_ before submitting the
feed anywhere, and written in the 10154's `feed` tag so it follows the key to
every device:

| Way                      | Address                                                                | Whose name    |
| ------------------------ | ---------------------------------------------------------------------- | ------------- |
| **The nsite gateway**    | `https://<npub>.nsite.run/feed.xml`                                    | the gateway's |
| **A domain of your own** | `https://podcast.example.com/feed.xml`, a reverse proxy to the gateway | yours         |

**Never an HTTP redirect in front of the gateway**: the apps follow a 301 and
remember where it lands. The browser cannot check a domain of one's own (the
gateway sends no CORS headers): open the address and look.

Managed addresses — a CNAME to a NostrPad domain, or a subdomain the operator
hands out — need the external service and a NostrPad domain: they are
«coming soon», and their code (`useDominiGestiti`, `IndirizzoStabile`) is kept
but switched off.

**The show's identity** (`podcast:guid`) is written into the card once: at
import it is inherited from the old feed; for a new podcast it is computed
from the address chosen in the Feed tab, or — when none was chosen — from the
address the feed is first published at, and written into the card right
after that first publication.

### Which key

Asked before the first card, on the import and in the profile: the active
identity, or **a dedicated key** NostrPad creates. A dedicated key separates the
show from the person, allows more than one podcast, and can one day be handed
over. Creating it: the key is born encrypted (NIP-49) and its nsec is shown
once, with an encrypted backup to download and a confirmation before anything
is published; the personal key publishes its 10064 naming the new one; the new
key publishes its profile (kind 0), its relay list (kind 10002, which the
feed service needs to find its events) and its Blossom servers (kind 10063),
both built from the endpoints in use and sent to the indexers too, leaving out
what only this device can reach; then the active identity switches to it, and its card names the personal key as `host`. Both stay among the
identities saved in the browser, each locked behind its own password.

When the key already has a card, the import has two cases only:

- **The same show**: the card has the `podcast:guid` the import inherits. It
  is a second batch, or a run resumed after an interruption. The import
  resumes: no question about the key, the card stays as it is, and only the
  missing episodes are published.
- **Another podcast**: one podcast per key, so the imported one goes on a
  **dedicated key**. Replacing a card that is out there would turn that
  podcast into another show for everyone following it.
- **A card made for this podcast**: the user can **adopt** it instead. The
  card takes the feed's fields where they differ, keeps its own where the feed
  is empty (an email, a language), keeps the tags the import does not write,
  and takes the inherited `podcast:guid`; then the episodes go on this key, as
  for the same show. A card without a `podcast:guid` has never had its feed
  published, so no app knows it and adopting it is safe. A card with another
  identity has had a feed out there: the import lists the signs it finds and
  asks for an explicit confirmation before changing it.

The same rule holds in _Podcast → Show_: «Start another podcast» offers only a
dedicated key.

### Moving a podcast, step by step

1. **Import** (_Podcast → Import_). Read the old feed by URL, or paste it or
   upload the file. The show's page on Spotify, Apple Podcasts, Amazon Music,
   YouTube or Podcast Index is not a feed: those platforms read the host's
   feed, and the import says where to find it. A feed with
   `<podcast:locked>yes` stops here. The preview shows the inherited identity,
   the warnings, what will not be carried (`podcast:soundbite`,
   `podcast:alternateEnclosure`, `podcast:location`, `podcast:license`…), the
   Lightning split with the old host's fee recipient unticked, and the
   episodes.
2. **Choose the key**, then publish the card and the episodes. **The files are
   copied to Blossom automatically.** A file that cannot be copied (Spotify's
   CDN, for one, does not let a browser download its files) stays at its
   original address: the episode is published and plays, and _Podcast →
   Episodes_ marks it. A server that lets no file be read is tried once per
   run: its other files are not attempted again, and say so. Later, once the
   external service's key is entered (_Settings → External services_; the
   service's address is the installation's), «Copy the files of N episodes to
   Blossom» in _Podcast → Episodes_ copies them all in one go — same GUID and
   date, with a deletion request (NIP-09) for the old version. Without the
   service, a file is replaced by hand in the episode's card, after downloading
   it from the old host's panel. **Episodes without a GUID** take their original audio URL as
   GUID, which is how the apps already knew them. The audio's size, declared
   by the old feed or measured on upload, is saved in the episode (a fourth
   element of its `audio` tag), so the feed never has to ask a server that
   does not answer browsers. **Whole files only**: a file that came through
   the service is checked against the SHA-256 the service declares before it
   goes to Blossom, whose own hash is checked after the upload. When the old
   host declares no length, or the size is more than 10% away from the old
   feed's, the file is copied and a note says to check it. Above the safety limit (2 GB) the import goes in
   batches, newest first; running it again skips what is already on the key.
3. **Publish the feed** (_Podcast → Feed_): choose the address, prepare,
   publish, check.
4. **Redirect on the old host** to that address. On Spotify for Creators it is
   a setting; the account stays open, and the redirect must stay on for at
   least four weeks, better for ever.
5. **Do not resubmit** where the show already is: _Podcast → Distribution_
   marks those platforms, from the links saved at import, and shows the
   redirect steps instead of «Submit». YouTube is the exception, below.

### The platforms

| Platform                             | Follows the move                                                      | Knows the episodes by                                               |
| ------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Spotify                              | A redirect setting in Spotify for Creators; show and followers stay   | Not documented                                                      |
| Apple Podcasts                       | 301 plus `<itunes:new-feed-url>` in the new feed, at least four weeks | GUID, documented: a new GUID means a duplicate and reset statistics |
| Amazon Music                         | No specific documentation; follows the 301 in practice                | Guides advise against changing episode IDs                          |
| YouTube                              | Not documented: relink the feed in Studio                             | Not documented; import only the episodes after the last one it has  |
| Podcast Index                        | Follows the 301 in practice                                           | The show by `podcast:guid`, which the new host must inherit         |
| Fountain (and Podverse, Castamatic…) | Reads from Podcast Index                                              | Ties Nostr comments and boosts to show and episodes through NIP-73  |

YouTube needs care of its own. It turns the feed into videos: unlink the old
feed in YouTube Studio, link the new one, and start from the episodes
published after the newest one YouTube already has — NostrPad proposes the date of
the newest imported episode. Titles and descriptions must carry no HTML (the
import turns descriptions into plain text), an episode's audio cannot be
replaced after YouTube has ingested it, and the ownership check goes to the
feed's email.

## The tags we do not know, and the `client` tag

Every event that leaves here carries `["client", "NostrPad"]` (NIP-89):
it says what composed it. It is added at signing time — it never appears in a
form or a preview, and it cannot be chosen — and it replaces another client's
name when you republish an event read elsewhere, because that new event is
written by this program. The signing desk, which signs other people's events,
adds nothing.

The other side of the same choice: **editing an event does not delete what the
form cannot represent**. When a published event is reopened, the tags the kind
does not write — another client's, or the ones our form does not pass on yet —
land in the «Tags» section at the bottom of the form, where they can be
corrected or removed by hand, and they go back out with the republished event.
This holds for the podcast card (10154) as for the other replaceable kinds.
That section is also where free tags are added, for whatever the client does
not provide for.

## What is not covered today

Honesty, not a list of excuses — so that whoever designs the next step knows
where they are starting from:

- **No asynchronous proposal for 10154.** Updating someone else's podcast card
  is only possible through NIP-46 delegation, never offline. Anyone who wants
  to propose a change to the card without being online together with the owner
  has no path in the client today.
- **10064 has no card of its own.** `KindRenderer.vue` has no branch for
  `renderer: 'podcast-authored'`: it falls back to the raw rendering
  (`EventRawCard`) instead of a readable card. It is not broken — that is the
  intended fallback for kinds without a renderer — but it is less clear than
  it could be.
- **No ownership transfer at the protocol level**, for the reasons in case 6:
  that is a NIP-F4 limit, not the client's.
- **Revoking a 10064 is not guaranteed.** Publishing it empty is forbidden by
  `build()` on purpose (an empty list makes no sense: it would remove the only
  signal it carries); the only path is a deletion request (kind 5), which
  relays may ignore.
- **No warning, in the client, when you are about to rotate the key of a
  podcast** that already has published episodes: nothing intercepts it,
  because "rotating the key" is, to the client, simply "using a different
  identity", indistinguishable from any other key change.
- **The managed stable addresses wait for a NostrPad domain** and the
  external service: until then, the nsite gateway or a domain of one's own.
- **The redirect itself is the creator's to do**, on the old host's panel, and
  so is YouTube Studio: NostrPad checks parity and guides, it has no access to
  either.
- **NIP-46 delegation is coming soon**: until then, the exportable proposal
  is the only way to have another key sign an episode.
- **Episodes born on a key before an import stay in its feed.** The client
  cannot delete events (no kind 5 yet): the import lists them, and the way out
  is a dedicated key.
- **Some Podcasting 2.0 tags are not carried**: soundbites, alternate
  enclosures, location, licence, value time splits. The import lists them, with
  how many episodes use them, before anything is published.

## References

- [NIP-F4](https://github.com/nostr-protocol/nips/blob/podcasts/54.md) — the
  specification: kinds 54 and 10154, and the related kind 10064.
- [`packages/nostr-core/src/kinds/definitions/podcast.ts`](../packages/nostr-core/src/kinds/definitions/podcast.ts) —
  the three definitions, with tests in
  [`podcast-attachments.test.ts`](../packages/nostr-core/test/podcast-attachments.test.ts).
- [`packages/nostr-core/src/episodes/index.ts`](../packages/nostr-core/src/episodes/index.ts) —
  the episode draft/proposal, with [`episodes.test.ts`](../packages/nostr-core/test/episodes.test.ts).
- [`packages/nostr-core/src/signers/`](../packages/nostr-core/src/signers/) —
  NIP-46 desk and delegation, with [`delegated-signing.test.ts`](../packages/nostr-core/test/delegated-signing.test.ts).
- [`packages/nostr-core/src/feed/index.ts`](../packages/nostr-core/src/feed/index.ts) —
  reading and verifying the feed, OPML generator, with [`feed.test.ts`](../packages/nostr-core/test/feed.test.ts).
- [`packages/nostr-core/src/podcast/import.ts`](../packages/nostr-core/src/podcast/import.ts) —
  reading another host's feed, with [`podcast-import.test.ts`](../packages/nostr-core/test/podcast-import.test.ts)
  and the fixtures beside it.
- [`packages/nostr-core/src/feed/indirizzo.ts`](../packages/nostr-core/src/feed/indirizzo.ts) —
  the stable address: subdomain names, CNAME records, the same-feed check, with
  [`stable-address.test.ts`](../packages/nostr-core/test/stable-address.test.ts).
- [`packages/nostr-core/src/kinds/definitions/http-auth.ts`](../packages/nostr-core/src/kinds/definitions/http-auth.ts) —
  NIP-98, the signed requests of the managed domains.
- [Podcasting 2.0 `podcast:guid`](https://podcasting2.org/docs/podcast-namespace/tags/guid),
  [NIP-73](https://github.com/nostr-protocol/nips/blob/master/73.md),
  [Apple: changing the RSS feed URL](https://podcasters.apple.com/support/change-the-rss-feed-url),
  [Spotify for Creators: switching away with a 301 redirect](https://support.spotify.com/us/creators/article/switching-away-from-spotify-for-creators-with-a-301-redirect/),
  [YouTube: delivering podcasts by RSS](https://support.google.com/youtube/answer/13525207?hl=en).
- [`doc/api-to-build.md`](../doc/api-to-build.md) — the prompts for the
  external service (audio domain, feed domain; K, L and M for the move and the
  stable address).
