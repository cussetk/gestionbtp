import Image from "next/image";

/** Cadre de téléphone autour d'une capture (390 × 844). Le reflet suit --p quand il est dans une ScrollScene. */
export function PhoneFrame({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`phone-frame relative overflow-hidden rounded-[2.4rem] border-[9px] border-[#0a1d28] bg-[#0a1d28] ${className}`}>
      <div className="relative aspect-[390/844] overflow-hidden rounded-[1.75rem] bg-white">{children}</div>
      <span className="phone-glare" aria-hidden="true" />
    </div>
  );
}

export function Screen({ src, alt, priority = false, className = "" }: { src: string; alt: string; priority?: boolean; className?: string }) {
  return <Image src={src} alt={alt} fill priority={priority} sizes="(min-width: 1024px) 340px, 72vw" className={`object-cover object-top ${className}`} />;
}
