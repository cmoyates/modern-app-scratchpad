# Seed stimuli: sources and licence

The sample library's photos (#27). Each one came from Unsplash and is "Free to use under the Unsplash License" (checked on its page, 2026-12-04): free for commercial and non-commercial use, with no permission or attribution needed. The licence doesn't allow selling unaltered copies or using them to build a competing photo service: https://unsplash.com/license

Each file was downloaded at 1200 px wide, converted with `cwebp -q 80 -metadata none`, and is named by its subject. The bucket key is `stimuli/<sha256 of the file>`, and `migrations/0005_seed_assessment_library.sql` holds the same hashes and dimensions (a test checks that they match).

| File | Unsplash photo | Photographer |
| --- | --- | --- |
| `green-produce.webp` | https://unsplash.com/photos/kcRFW-Hje8Y | Vitalii Pavlyshynets (@fishmac) |
| `travel-kit.webp` | https://unsplash.com/photos/n7AHammqRX4 | Oziel Gómez (@ozgomz) |
| `autumn-tea.webp` | https://unsplash.com/photos/JfaJOwFPEEM | Mariana Medvedeva (@nobiteuntilphoto) |
| `hand-tools.webp` | https://unsplash.com/photos/Z3vFp7szCAY | Julie Molliver (@jmolliver) |
| `kitchen-yellow.webp` | https://unsplash.com/photos/oQvESMKUkzM | Toa Heftiba (@heftiba) |
| `workshop.webp` | https://unsplash.com/photos/EJU7A__krX0 | benjamin lehman (@abject) |

To add stimuli: put the WebP file here, add a row above, and add a new migration with its asset row (never edit `0005`). The `StimuliSeed` action uploads every `.webp` in this folder on the next `alchemy deploy` or `alchemy dev`.
