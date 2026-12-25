---
layout: page
comments: False
signed: True
licence: Creative Commons
title: Secure Contact
description: "Contact Greg via Signal or email. GPG public key included for encrypted communication."
search_terms: [contact, get in touch, message, pgp, encryption]
redirect_from:
  - /contact
  - /Contact
---

[Commit history](https://github.com/gregology/gregology.github.io/commits/master/secure.md) - [Wayback Machine history](https://web.archive.org/web/2018*/https://gregology.net/secure/)

### Contact

<p>
Email: <a href='mailto:greg@gho.st'>Greg@gho.st</a><br>
Signal: <a href='https://signal.me/#p/+16132626705'>+1 613 262 6705</a><br>


Note: my phone number does not work for regular phone calls or sms<br>
</p>

### Public Key

Given the chatter about possible breaking of RSA and elliptic curves I am upgrading my public key to use `SLH-DSA-SHAKE-256s`.

All posts and some pages (including this one) are signed with this key. My [key transition statement](/key-transition-2026-12-04.txt) explains the change. It is signed with both this key ([signature](/key-transition-2026-12-04.txt.sig)) and my previous PGP key ([signature](/key-transition-2026-12-04.txt.asc)).

```
-----BEGIN PUBLIC KEY-----
MFAwCwYJYIZIAWUDBAMeA0EA928OsXwwE80rmOzHm2yVVQtwA3HrQ7tvFNBXa0VO
9YKgKtYE6x6t3d3KEi42cG5sSNHRAeMvcfPZ0Pwu80p6kQ==
-----END PUBLIC KEY-----
```

This public key is also available at [gregology.net/public_key.pem](/public_key.pem).

### GPG Keychain

I signed my posts and some pages with this key from 2022-02-02 until 2026-12-04. It still signs my git commits. I also own [gregology.crypto](https://gregology.crypto), a blockchain domain:

- **Browsers:** `.crypto` isn't in the [DNS root zone](https://data.iana.org/TLD/tlds-alpha-by-domain.txt), so most browsers can't open it. [Brave](https://brave.com/blog/brave-crypto-dns-strategy/) can, and others need [Unstoppable Domains' extension](https://unstoppabledomains.com/extension).
- **Record:** the name is a token on the [Polygon blockchain](https://polygonscan.com/token/0xa9a6a3626993d487d2dbda3173cf58ca1a9d9e9f?a=42978996453090544449370810684475437423322176935978005936595271513985315136829). It [points to a page on IPFS](https://api.unstoppabledomains.com/metadata/gregology.crypto), a peer-to-peer file network. I found no host serving that page on 2026-12-24, so the domain may not load.

```
{% include_relative public_key.asc %}
```

### ssh-ed25519 public key

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMu3Bnl1oq9huPBb+i2NhYitrNAhPkO7DEMgNojNAx3E greg@gho.st
```

note: I have deprecated my previous ssh-rsa key in favour of this ssh-ed25519 key.
