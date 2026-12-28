# Hello, and welcome

This is the code behind my portfolio, [michaelnatenzon.com](https://www.michaelnatenzon.com).
I'm Michael, a Staff Machine Learning Engineer working on fraud prevention.
Everything that makes up the website is here, so have a look around.

It is plain HTML, CSS and JavaScript, put together by one Python script. There is no framework,
no database and nothing to install.

## Good places to start

- [`content.toml`](content.toml): all the text on the website, in one file
- [`src/site.js`](src/site.js): the opening animation and the sections that unfold
- [`build.py`](build.py): turns the text, templates and styles into the finished website
- [`server/`](server): takes a clean Linux server to a secured, live website with one command

## Is the live website really this code?

You can check. At the bottom of [the website](https://www.michaelnatenzon.com), hover over the short code
next to "Signed release". Your browser then compares every file it received with the version I signed
using a physical security key.

[How the signing works](SIGNED-RELEASES.md) explains what that proves, what it doesn't,
and how to compare the website with this repository yourself.
