# تصاویر شخصیت‌ها

Each character in `www/character.json` is rendered from `image/characther/<id>.png` when its `imagePath` is empty. For example:

- `anime_002_character_04` → `anime_002_character_04.png`

Drop the PNG files for the roster in this folder. A missing file falls back to a generated SVG avatar, so the app keeps working before the artwork is added.
