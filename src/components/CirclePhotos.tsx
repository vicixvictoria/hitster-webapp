import photo1 from '../assets/family/family-1.jpg';
import photo2 from '../assets/family/family-2.jpg';
import photo3 from '../assets/family/family-3.jpg';
import photo4 from '../assets/family/family-4.jpg';
import photo5 from '../assets/family/family-5.jpg';
import photo6 from '../assets/family/family-6.jpg';
import photo7 from '../assets/family/family-7.jpg';
import photo8 from '../assets/family/family-8.jpg';
import photo9 from '../assets/family/family-9.jpg';

// Die Fotos sind bereits quadratisch auf die Gesichter zugeschnitten.
// Reihenfolge = Position auf der Seite (siehe .circle-photo:nth-child in App.css).
const photos = [photo6, photo5, photo7, photo2, photo9, photo1, photo4, photo3, photo8];

/** `scanning`: auf dem Handy ausblenden, weil das Kamerabild dann den ganzen Platz braucht. */
export default function CirclePhotos({ scanning = false }: { scanning?: boolean }) {
  return (
    <div className={scanning ? 'circle-photos scanning' : 'circle-photos'} aria-hidden="true">
      {photos.map((src) => (
        <img className="circle-photo" src={src} alt="" key={src} />
      ))}
    </div>
  );
}
