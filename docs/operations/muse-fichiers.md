# Muse — joindre les documents
1. POST /api/files/link avec ton jeton de service et {"application_id":123,"kind":"cv"}.
2. Télécharge l'URL reçue dans les 10 minutes : elle fonctionne une seule fois, sans en-tête.
3. Joins le PDF dans le champ CV du formulaire ; répète avec kind "letter".
4. Si 409 file_not_accessible, téléverse le PDF via POST /api/drive/upload, puis mets son lien dans la candidature.
5. Si 410, crée un nouveau lien ; si 503 drive_unavailable, réessaie le même lien.
6. Ne partage pas les URL et ne les écris pas dans les journaux.
7. Déploiement : appliquer schema-file-links.sql et prévoir Access Bypass uniquement sur /f/*.
