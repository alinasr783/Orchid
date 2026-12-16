import { Facebook, Instagram, Linkedin, Twitter, Youtube, Send, Music2, MessageCircle, Globe } from 'lucide-react'

const ICONS = {
  facebook: Facebook,
  instagram: Instagram,
  linkedin: Linkedin,
  twitter: Twitter,
  x: Twitter,
  youtube: Youtube,
  telegram: Send,
  tiktok: Music2,
  whatsapp: MessageCircle,
}

const COLORS = {
  facebook: 'text-blue-600',
  instagram: 'text-pink-600',
  linkedin: 'text-sky-700',
  twitter: 'text-slate-800 dark:text-slate-200',
  x: 'text-slate-800 dark:text-slate-200',
  youtube: 'text-red-600',
  telegram: 'text-sky-500',
  tiktok: 'text-slate-800 dark:text-slate-200',
  whatsapp: 'text-emerald-600',
}

export default function SocialIcon({ platform, className = 'h-4 w-4', colored = false }) {
  const key = String(platform || '').toLowerCase()
  const Icon = ICONS[key] || Globe
  return <Icon className={`${className} ${colored ? COLORS[key] || 'text-emerald-600' : ''}`} />
}
