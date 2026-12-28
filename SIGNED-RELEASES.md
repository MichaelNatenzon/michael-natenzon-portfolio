# How this website is signed

Every version of the website is signed with a hardware security key before it goes live.
The key only signs when someone touches it, and the signing key cannot be copied off it.

## What happens at each release

1. `build.py` builds the website and writes `MANIFEST.sha256`, a list with the SHA-256 hash of every file.
   A hash is a fingerprint: change one letter in a file and its hash is completely different.
2. I sign that list with the security key.
3. The server checks the signature and every file before it publishes anything. If the signature is missing
   or one file differs, the version that was already live stays up.

The short code at the bottom of the website is the start of the hash of that list, so it names the exact release.

## What the check in the footer does

Your browser downloads the list and its signature, checks the signature against the public keys in
[`signers`](signers), then hashes every file of the website and compares. The code is in
[`src/release.js`](src/release.js).

## What it doesn't prove

- **The check comes from the website it is checking.** Someone who took over the server could also
  replace the check. The steps below don't have that weakness.
- **Google Analytics is not covered.** It loads a script from Google, which can change at any time.

## Check it without trusting the website

In a copy of this repository. The public keys come from here, not from the website:

```
curl -O https://www.michaelnatenzon.com/release/MANIFEST.sha256
curl -O https://www.michaelnatenzon.com/release/MANIFEST.sha256.sig
ssh-keygen -Y verify -f signers -I site -n site-release -s MANIFEST.sha256.sig < MANIFEST.sha256
```

Then build the website and compare it with the live one:

```
python3 build.py
cmp MANIFEST.sha256 release/MANIFEST.sha256 && echo "The live website is this code"
```

If they differ, the code here may be newer than the version that is live.
