# Furphy

**Websites quietly collect information about you. Furphy feeds them a load of rubbish.**

It's a free Mac app that browses Australian websites as eleven made-up people, including grey nomads, a FIFO worker, a lawn fanatic, a knitting great-grandmother and an absolute cheapskate. Tracking companies collect their habits too, and you get to watch how much they swallowed.

Website: [spinifexapps.com/furphy.html](https://spinifexapps.com/furphy.html)

## Get started

1. Download **Furphy.dmg** from the [latest release](../../releases/latest).
2. Open it and drag **Furphy** into **Applications**.
3. Open Furphy and press **Start Furphy**.

A small browser window appears in the corner of your screen. That's one of your fake people. Leave it be. You can close the Furphy window and it keeps going; the 🎭 icon at the top of your screen brings it back.

## You need

- A Mac with macOS 13.5 or newer
- Google Chrome (or Chromium)
- Unlimited internet. It browses all day, so don't use it on a hotspot or a capped plan.

Tested on Apple silicon Macs. It includes an Intel version that hasn't been tried yet.

## What it does

- Opens web pages, scrolls them, and sometimes follows one link on the same site.
- Rests 2 to 5 minutes between people, so no website gets hammered.
- **Make your own:** invent a fake person and choose which websites they visit.
- **Twin Maker:** makes fake versions of you (your name, a made-up address, birthday and phone number) to type into forms that ask for too much, and records who got which one. Don't use them with banks, government, insurers or anyone else you're legally required to tell the truth.
- Counts the tracking companies each page contacts.
- **Find it cheaper:** opens price comparison searches for you in a separate window.
- **Who gets the cheapest price?** Opens one product page as each person, plus two strangers, and shows you the price each was given.

## What it never does

- Log in, type into a website, fill in forms, buy anything or click ads.
- Open your own browser profile, history or passwords. Each fake person has their own empty browser folder.
- Send anything about you to anyone, including whoever made it.
- Sneak past a site that says no. If a visit is refused, it records that and moves on.

Some websites may ask you to prove you're not a robot more often, and you might see some of the fake interests in your own ads.

## It doesn't hide you

Furphy doesn't hide your IP address. The fake people use the same internet connection as you, so a tracking company can work out they're from the same household. The aim is to muddy what they know about that household, not to make you anonymous. A company that looks closely may also spot the fake visits and throw them out.

## Don't take our word for it

- Open **Console** in the app to see every page it opens and every address that page contacts.
- Read the code. It's small, with no third-party packages:

| File | What's in it |
| --- | --- |
| `engine.mjs` | Everything the fake people do |
| `pricetest.mjs` | The price test |
| `twins.mjs` | Twin Maker |
| `server.mjs` | The dashboard's local server, only reachable from your own Mac |
| `dashboard.html` | What you see in the app |
| `personas.json` | The built-in people and the websites they visit |
| `trackers.json` | The tracking companies it counts |
| `mac/main.swift` | The Mac app around it |

## Remove it

Quit Furphy from the 🎭 icon, drag it from Applications to the Trash, and delete the folder `~/Library/Application Support/Furphy`.

## Build it yourself

To try it without building, install [Node](https://nodejs.org), run `node server.mjs` and open http://localhost:4817.

To build the app you need Xcode's command line tools, an Apple Developer ID, and the official Node builds for both Mac chips unpacked into `vendor/arm64` and `vendor/x64`. Then:

```bash
mac/build.sh            # build and sign
mac/build.sh notarise   # also get Apple's approval and make dist/Furphy.dmg
```

## What's new

See the [change log](CHANGELOG.md).

## Licence

[MIT](LICENSE). Free to use, change and share.
