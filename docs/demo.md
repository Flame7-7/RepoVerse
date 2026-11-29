# Recording a RepoVerse demo

Run RepoVerse locally and open it in a browser with WebGL 2 enabled. Use a 16:9 browser viewport such as 1920 × 1080, a normal 100% zoom level, and a clean browser profile. Open a sample repository once before recording to warm the API cache, then return to the landing page with the RepoVerse button.

## A 25-second shot list

1. Hold on the landing page long enough to see the stars and galaxy move. Paste `https://github.com/pallets/click` and press Enter.
2. Let the input and galaxy dissolve into the orbital map. Drag gently to orbit the repository, then enter `src/click`.
3. Search for `decorators.py`. Pause on the camera flight and code inspector, open **Imports**, and follow an internal reference.
4. Switch to **Graph** to show the same directory and selection in 2D. End on the repository name, breadcrumb, and source panel.

Record the browser window with your screen recorder. Export an MP4 at the recording resolution. Keep the cursor visible for interactions and trim idle time at the beginning and end. Use the system reduced-motion setting when recording a lower-motion version.

## Screenshots

Use the browser's area or viewport capture to save a PNG. Capture one image from the landing page and one from the explorer after selection and camera motion have settled. A third 2D shot can show the import links for the same file. Use the public repository commit displayed in the explorer footer when captioning a screenshot.

## Landing artwork

The [galaxy asset](../frontend/public/galaxy.jpg) was generated using the built-in ImageGen tool and compressed to JPEG. The generation prompt is quoted below.

> Use case: photorealistic-natural. Create a 3:2 landscape astronomical long-exposure image for a cinematic black developer-tool landing page. A large slightly tilted spiral galaxy occupies the lower half, centered around x=52%, y=69%, its disk sweeping left to right with very thin richly detailed luminous indigo, violet and dusty blue filaments. View the galaxy from a moderately low angle, a wide full spiral, with delicately defined multiple dusty arms, restrained blue-purple nebular clouds, speckled star clusters, realistic depth. The bottom edge is near black, and the top 45 percent should be almost entirely black (#050508) with just a few tiny dim pinpoint stars so high contrast white website typography can sit clearly in front. Keep the galactic core small, pale lavender without large white overexposure. High-end astrophotography, an unusual elegant wide angle, natural grain and very deep blacks. Nothing else: no text, no lettering, no graphics, no logos, no watermark, no planets, no lens flares.
