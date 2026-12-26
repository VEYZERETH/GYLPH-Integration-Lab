GYLPH INTEGRATION LAB — CHARACTER RENDER FIX v0.21.1
PHONE UPLOAD GUIDE

This ZIP contains FOUR actual replacement JavaScript files.

UPLOAD THESE FOUR FILES ONLY:
  glb.js
  character.js
  game.js
  sw.js

WHERE THEY GO:
Upload the four files to the ROOT of:
  https://github.com/VEYZERETH/GYLPH-Integration-Lab

The root is the same level where index.html, game.js, and character.js are already located. Replace the existing files with the same names. Keep the filenames exactly as shown.

PHONE WORKFLOW:
1. Download and extract this ZIP on your phone.
2. Open the repository on GitHub.
3. Choose Add file → Upload files.
4. Select the FOUR .js files listed above from the extracted folder.
5. Commit the changes to the main branch.

Do NOT upload this README, PATCH-MANIFEST, or TEST-REPORT. They are reference notes only. Do not upload the ZIP itself into the repository.

AFTER UPLOAD:
Open the game at:
  https://veyzereth.github.io/GYLPH-Integration-Lab/

Close the old game tab/app page and reopen the link so the v0.21.1 service-worker cache can activate. The small status line at the top should show "v0.21.1" and then "GLB character ready" when the new model has finished loading. If the GLB renderer encounters a JavaScript drawing error, the message will say that it is using the fallback rig instead of leaving the player invisible.

EXPECTED FIXES:
- The current character's 32-bit index buffer is safely converted to 16-bit because every index fits. This avoids requiring the optional OES_element_index_uint extension on mobile WebGL 1 devices.
- Third-person camera collision no longer suppresses both the GLB character and the fallback character. First-person mode still hides the body intentionally.
- A JavaScript error while updating/drawing the GLB rig switches back to the fallback rig on the next frame.
