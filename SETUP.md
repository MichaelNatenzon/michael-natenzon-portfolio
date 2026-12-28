# Setup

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

## Put it live

1. **Sign the release** with a hardware key:
   ```
   ssh-keygen -Y sign -f ~/.ssh/site_signing -n site-release release/MANIFEST.sha256
   ```
2. **Copy this folder** to the server.
3. **Run one command** there: `sudo sh run.sh`. For later updates: `sudo site-update <folder>`

`server/update.sh` runs first and checks the signature and every file, scripts included. The server keeps
this checker and the keys from the first run, so later folders cannot bring their own.

`server/lockdown.sh` installs security updates (daily after that), allows SSH with keys only, sets up a firewall
and puts a sandbox around nginx. It asks for a second login before it keeps the SSH and firewall changes,
and undoes them without one.

`server/deploy.sh` gets the certificate and goes live. If anything is wrong, the website that was there stays up.

## Use it for your own website

Change `content.toml`, `settings.toml`, `assets/`, `signers`, `server/server.conf` and `server/login_keys`,
then build and sign. Another website on the same server is another copy of this folder.

The font is [Raleway](https://github.com/googlefonts/raleway), under the
[SIL Open Font License](assets/fonts/OFL.txt).
