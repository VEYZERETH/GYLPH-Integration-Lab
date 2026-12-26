GYLPH INTEGRATION LAB — v0.21.0
PHONE UPLOAD INSTRUCTIONS

This archive contains SEVEN actual replacement JavaScript files from the live Integration Lab source, plus these notes. It does not contain an installer script.

UPLOAD THESE SEVEN FILES ONLY:
  inventory.js
  logic.js
  input.js
  character.js
  glb.js
  game.js
  sw.js

WHERE THEY GO:
Upload all seven files to the ROOT of:
  https://github.com/VEYZERETH/GYLPH-Integration-Lab

The root is the same level where index.html and game.js are already located. Keep the filenames exactly as shown. These files replace the existing files with the same names.

PHONE WORKFLOW:
1. Download and extract this ZIP on your phone.
2. Open the GYLPH-Integration-Lab repository on GitHub.
3. Choose Add file → Upload files.
4. Select the SEVEN .js files listed above from the extracted folder.
5. Commit the changes to the main branch.

Do NOT upload this README, PATCH-MANIFEST, or TEST-REPORT. They are reference notes only. There is no PowerShell command, local Git command, or installer to run.

AFTER UPLOAD:
Open https://veyzereth.github.io/GYLPH-Integration-Lab/ and refresh/reopen the game so the 0.21.0 service-worker cache is activated.

TEST IN FREE ROAM:
1. Start Free Roam. A small gold-trimmed Jetpack pickup is placed a short distance from the spawn point if the profile does not already own one.
2. Walk into the pickup to acquire it.
3. Open Inventory → Equipment and choose “Equip to back”. The pack should appear on the rigged character's back.
4. With Aura inactive, hold the existing Fly button. Jetpack flight should use the player's fuel bar.
5. Activate Aura with the existing Aura control. While Aura is active, hold Fly: the character should use Aura flight, and Jetpack fuel should not drain.
6. While Aura flight is active, stand still to see Hover, move to see Cruise, and double-tap Fly within about 320 ms to trigger a short Burst.
7. Open Inventory again and use “Unequip Jetpack” to remove the back-mounted equipment.

IMPORTANT SCOPE NOTES:
- Aura energy and Jetpack fuel remain separate resources.
- The existing martial-art leap movement hook is preserved; martial movement was not replaced by flight.
- The five rig-pose layers are Aura Hover, Aura Cruise, Aura Burst, Jetpack Flight, and an Elemental Flight pose hook.
- The current Integration Lab profile is Veyzereth. The Elemental pose hook is not a complete Guild/elemental flight system; elemental profile selection, elemental abilities, and their individual resource rules are not present in this build.
- The five poses are procedural additive rig poses over existing GLB clips, not newly authored animation clips. Their transforms pass automated skeleton checks, but visual alignment still needs the in-game check above.
