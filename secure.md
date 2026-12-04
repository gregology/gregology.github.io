---
layout: page
comments: False
signed: True
licence: Creative Commons
title: Secure Contact
description: "Contact Greg via Signal, Telegram, or email. GPG public key included for encrypted communication."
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

This is my new public key. I will be resigning all of the content on gregology.net shortly.

```
-----BEGIN PUBLIC KEY-----
MFAwCwYJYIZIAWUDBAMeA0EA928OsXwwE80rmOzHm2yVVQtwA3HrQ7tvFNBXa0VO
9YKgKtYE6x6t3d3KEi42cG5sSNHRAeMvcfPZ0Pwu80p6kQ==
-----END PUBLIC KEY-----
```

### GPG Keychain

All posts and some pages (including this one) are signed with this key. This public key is also avaliable at [gregology.crypto](https://gregology.crypto).

```
{% include_relative public_key.asc %}
```

### ssh-ed25519 public key

```
ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMu3Bnl1oq9huPBb+i2NhYitrNAhPkO7DEMgNojNAx3E greg@gho.st
```

note: I have deprecated my previous ssh-rsa key in favour of this ssh-ed25519 key.
