-- Comprobantes de seña: además de JPG, PNG, WEBP y PDF, acepta HEIC/HEIF (iPhone), GIF y AVIF.
update storage.buckets
set allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif','image/gif','image/avif','application/pdf']
where id = 'comprobantes';
