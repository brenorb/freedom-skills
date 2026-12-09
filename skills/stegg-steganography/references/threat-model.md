# threat model notes for stegg

Read this file before using steganography in high-risk contexts involving device seizure, traffic monitoring, or content inspection capabilities.

## What steganography is good for

- Concealing that a file contains an embedded payload at all
- Smuggling a small ciphertext blob inside an innocuous-looking image
- Reducing attention on a transfer when the adversary is doing shallow inspection

## What steganography does not solve

- Endpoint compromise
- Malware on the sending or receiving device
- A coerced unlock or forensic seizure of the device holding plaintext
- Protection of the payload if the payload itself is not encrypted
- Safe delivery through platforms that resize, recompress, or strip files

## Safer operating pattern

1. Create the sensitive content locally.
2. Encrypt it first with a separate tool and store the ciphertext as a file.
3. Embed the ciphertext file in a fresh PNG carrier with `uvx --from stegg==3.0.0 stegg encode-cmd -s interleaved`.
4. Decode to a separate file and compare its bytes with the embedded ciphertext before sending anything onward. Keep originals when verification fails.
5. Use a path that preserves the image byte-for-byte, compare image digests at both ends, and verify recovery from the received copy.
6. Keep plaintext and stego outputs compartmentalized.

## Transfer channels to avoid

- Social media uploads
- Messaging platforms that resize or recompress images
- CMS pipelines that convert PNG to JPEG or WebP
- Any workflow that adds watermarks or strips metadata unpredictably

## Operational mistakes that matter

- Putting the real secret directly in a shell argument instead of a file
- Reusing the same carrier repeatedly for multiple sensitive payloads
- Forgetting to verify the round trip before the original plaintext is moved or deleted
- Treating built-in stego passwords as a substitute for independent encryption
- Assuming concealment still helps after the device or workstation is already compromised
