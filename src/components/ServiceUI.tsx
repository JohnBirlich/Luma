import { useId, useLayoutEffect, useRef } from 'react';
import { useText } from '../i18n/context';
import type { WebSiteController } from '../player/useWebSite';
import yandex from '../assets/playlist-sources/yandex-music.png';
import cloud from '../assets/playlist-sources/soundcloud.svg';

export function ServiceLogo({id}:{id?:string}) {
  const gradient = useId();
  if (id === 'yandex' || id === 'soundcloud') return <img className={'service-logo '+id} alt="" src={id === 'yandex' ? yandex : cloud}/>;
  if (!id || !['youtube','vk','spotify','apple'].includes(id)) return null;
  return <svg className="service-logo" viewBox="0 0 32 32" aria-hidden="true">
    <defs><linearGradient id={gradient} x2="0.35" y2="1"><stop stopColor={id==='vk'?'#087aff':'#fa5259'}/><stop offset=".6" stopColor={id==='vk'?'#ee51ff':'#c94cb1'}/><stop offset="1" stopColor={id==='vk'?'#ee51ff':'#318eff'}/></linearGradient></defs>
    {id==='youtube' && <><circle cx="16" cy="16" r="16" fill="red"/><circle cx="16" cy="16" r="9" stroke="white" fill="none"/><path d="M13 11L21 16L13 21Z" fill="white"/></>}
    {id==='spotify' && <g stroke="#29e46d" fill="none"><circle cx="16" cy="16" r="15" fill="#141414" strokeWidth="1.5"/><path strokeLinecap="round" strokeWidth="2.5" d="M7 11Q16 8 25 13M8 16Q16 13 23 18M10 21Q16 19 21 22"/></g>}
    {id==='vk' && <><rect width="32" height="32" rx="8" fill={'url(#'+gradient+')'}/><path d="M6 17v3M11 14v4M16 16v6M21 12v5M26 14v5" stroke="white" strokeWidth="3" strokeLinecap="round"/></>}
    {id==='apple' && <><circle cx="16" cy="16" r="15" fill="#fafafa" stroke={'url(#'+gradient+')'} strokeWidth="2"/><path fill={'url(#'+gradient+')'} d="M12 9L23 7V21a3.5 3.5 0 1 1-2-3V12l-7 1.5V23a3.5 3.5 0 1 1-2-3Z"/></>}
  </svg>;
}

export function ServiceQueue({rows,open}:{rows:string[];open:()=>void}) {
  const t=useText();
  return <section className="service-queue">
    <strong>{t('Далее')}</strong>
    {rows.length ? <ol>{rows.slice(0,10).map((name,i)=><li key={i}><span>{String(i+1).padStart(2,"0")}</span>{name}</li>)}</ol> :
      <p>{t.language==='ru'?'Очередь не видна. Откройте её в плеере сервиса.':'Open the queue in the service player to show tracks here.'}</p>}
    <button className="button outline-button" onClick={open}>{t.language==='ru'?'К сервису':'Open service'}</button>
  </section>;
}

export type VideoView = {id:number; layout: WebSiteController['layout']};
export function VideoSlot({id,layout}:VideoView) {
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const node=slot.current!;
    const place=()=>{
      const {x,y,width,height}=node.getBoundingClientRect();
      if(x<0 || y<0 || x+width>innerWidth+1 || y+height>innerHeight+1) return layout(id,null,false);
      layout(id,{x,y,width,height,video:true},true);
    };
    const observer=new ResizeObserver(place);
    observer.observe(node);
    window.addEventListener('scroll',place,true);
    window.addEventListener('resize',place);
    const frame=requestAnimationFrame(place);
    return ()=>{ cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener('scroll',place,true); window.removeEventListener('resize',place); layout(id,null,false); };
  },[id,layout]);
  return <div ref={slot} style={{width:'100%',aspectRatio:'16/9',background:'#111'}}/>;
}
