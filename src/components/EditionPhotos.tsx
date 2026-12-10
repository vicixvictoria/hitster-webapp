import { useEdition } from '../lib/edition';
import CirclePhotos from './CirclePhotos';
import HeartPhotos from './HeartPhotos';

export default function EditionPhotos({ scanning = false }: { scanning?: boolean }) {
  const { edition } = useEdition();
  return edition.id === 'family' ? <CirclePhotos scanning={scanning} /> : <HeartPhotos />;
}
