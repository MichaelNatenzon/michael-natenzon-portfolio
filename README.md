# michaelnatenzon.com

The code behind [my website](https://www.michaelnatenzon.com): plain HTML, CSS and JavaScript,
put together by one Python script. No framework, no packages, no database, nothing running on
the server but a web server handing out files.

## Build it

```
python3 build.py                                 # needs Python 3.11 or newer, nothing to install
python3 -m http.server -d release/www            # then open http://localhost:8000
```

## Where things are

| Path | What it is |
|---|---|
| `content.toml` | All the text on the site |
| `settings.toml` | Name, domains, profiles, analytics |
| `templates/` | The HTML of each page |
| `src/` | Styles, one file per area of the page, and the scripts |
| `assets/` | Images, documents, icons, font |
| `pages/` | Custom pages with their own scripts and styles |
| `build.py` | Turns all of the above into `release/` |
| `signers` | The public keys that may sign a release |
| `run.sh`, `server/` | Turn a clean Debian server into this website |

To use it for another website, change `content.toml`, `settings.toml` and `assets/`.

## Put it live

1. **Sign the release** with the hardware key. Only a touch on the key makes a valid signature:
   ```
   ssh-keygen -Y sign -f ~/.ssh/site_signing -n site-release release/MANIFEST.sha256
   ```
2. **Copy this folder** to the server.
3. **Run one command** there: `sudo sh run.sh`. For later updates: `sudo site-update <folder>`

The first thing that runs is `server/update.sh`: it checks the signature and every file, scripts included.
The server keeps this checker and the keys from the first run, so later folders cannot bring their own.
Then comes `server/lockdown.sh`: security updates (daily after that), SSH with keys only, a firewall
that lets in SSH and the website, and a sandbox around nginx. It asks for a second login before it keeps the
SSH and firewall changes, and undoes them without one. Last, `server/deploy.sh` gets the certificate and goes live. If anything is wrong it stops, and the website
that was there stays up.

For your own server, change `settings.toml`, `signers`, `server/server.conf` and `server/login_keys`,
then build and sign.
Another website on the same server is another copy of this folder.

## How it works

- **The build** fills the templates with the text and writes the website to `release/www`.
  It stops with a message if a link is broken or a page would break the server's security rules.
- **Security by leaving things out.** No inline code and no scripts from elsewhere, with Google Analytics
  as the one exception, so the server can send a strict Content Security Policy.
- **Every release lists its files and is signed.** `MANIFEST.sha256` holds the hash of each one, and
  [this page](https://www.michaelnatenzon.com/verify/) checks the live site against it in your browser.
- **It works without JavaScript**, with a keyboard, and with animations turned off.

The font is [Raleway](https://github.com/googlefonts/raleway), under the
[SIL Open Font License](assets/fonts/OFL.txt).
