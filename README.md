# Pulse Studio
Un visualizer audio/MIDI personnel, statique et local, prévu pour GitHub Pages.

## Utilisation
1. Ouvrir `index.html` dans un navigateur moderne (Chrome, Edge, Safari selon support des codecs), ou héberger les fichiers sur GitHub Pages.
2. Importer le master audio. Glisser sur la waveform pour choisir un extrait, ou entrer les deux temps en secondes.
3. Choisir Player, Spectrum, MIDI Reactive ou Piano Roll. Importer les pistes MIDI si nécessaire, choisir un effet par piste et régler le décalage temporel si besoin.
4. Choisir titre, artiste, couleurs, pochette, résolution, FPS et débit.
5. Exporter : MP4 H.264/AAC accéléré via WebCodecs lorsqu'il est disponible ; sinon MediaRecorder MP4 en temps réel si pris en charge. WebM en temps réel est proposé séparément. La compatibilité MP4 dépend du navigateur et des codecs de l'appareil.

Tout est traité localement, sans dépendance serveur ni CDN.

## Déploiement GitHub Pages
Créer un dépôt `pulse-studio`, ajouter les fichiers de ce dossier à la racine, puis aller dans Settings → Pages → Build and deployment → Deploy from a branch → main / (root) → Save. La page sera disponible sur `https://<utilisateur>.github.io/pulse-studio/`.

## Structure
- `index.html` : interface.
- `style.css` : mise en page responsive.
- `app.js` : moteur Canvas, audio, timeline, templates, encodage.
- `midi.js` : parser MIDI Standard Format 0/1 avec tempo map.
- `mp4.js` : conteneur ISO BMFF pour flux AVC/AAC.

## Version 0.2
- Aperçu fixe, panneaux indépendants défilants, onglets sur mobile.
- Liste MIDI à hauteur limitée ; décalage signé (négatif = avance).
- Piano roll vertical adaptatif sans grille ni clavier.
- Waveform HD continue, défilant sous une tête centrale, bords fondus et zoom réglable.
- Dans les rendus, seuls le titre et l’artiste apparaissent.
