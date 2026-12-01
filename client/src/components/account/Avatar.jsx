import { useState } from 'react';
import { initials } from '../../lib/profile.js';

/** The account picture, or initials when there is none or it fails to load. Fills its parent. */
export default function Avatar({ name, url }) {
  const [failedUrl, setFailedUrl] = useState(null);
  if (!url || url === failedUrl) return initials(name);
  return (
    <img
      src={url}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url)}
      className="size-full rounded-full object-cover"
    />
  );
}
