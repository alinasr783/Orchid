import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Defaults = the values that were hardcoded before. Used until the DB answers
// (or if the tables don't exist yet).
export const DEFAULT_SETTINGS = {
  phone: '01104620984',
  whatsapp_number: '201104620984',
  email: 'sales@orchidchemi.com',
  phone_note_ar: 'متاح من 9 صباحاً حتى 5 مساءً',
  phone_note_en: 'Available from 9 AM to 5 PM',
  email_note_ar: 'نرد خلال 24 ساعة',
  email_note_en: 'Response within 24 hours',
  address_ar: '1 شارع الجوت، أمام محطة مترو كلية الزراعة',
  address_en: '1 El-Gout Street, In front of Agriculture College Metro Station',
  address_line2_ar: 'جامعة عين شمس، القاهرة',
  address_line2_en: 'Ain Shams University, Cairo',
  footer_address_ar: '1 شارع الجوت، القاهرة',
  footer_address_en: '1 El-Gout Street, Cairo',
  map_url: '',
  working_hours_ar: 'السبت - الخميس: 9 ص - 5 م',
  working_hours_en: 'Saturday - Thursday: 9 AM - 5 PM',
  working_hours_note_ar: 'الجمعة: مغلق',
  working_hours_note_en: 'Friday: Closed',
  whatsapp_message_ar: 'مرحباً، أود الاستفسار عن خدماتكم',
  whatsapp_message_en: 'Hello, I would like to inquire about your services',
}

export const DEFAULT_SOCIAL_LINKS = [
  { id: 'fb', platform: 'facebook', label: 'Facebook', url: 'https://www.facebook.com/share/1FPbbgPCRq/', is_active: true },
]

let cache = null
let inflight = null
const listeners = new Set()

async function loadSiteData() {
  if (!supabase) return { settings: DEFAULT_SETTINGS, socialLinks: DEFAULT_SOCIAL_LINKS }
  const [settingsRes, socialRes] = await Promise.all([
    supabase.from('site_settings').select('key,value'),
    supabase.from('social_links').select('*').eq('is_active', true).order('sort_order', { ascending: true }),
  ])
  const settings = { ...DEFAULT_SETTINGS }
  if (!settingsRes.error && Array.isArray(settingsRes.data)) {
    for (const row of settingsRes.data) {
      if (row && row.key && row.value !== null && row.value !== undefined) settings[row.key] = row.value
    }
  }
  const socialLinks = !socialRes.error && Array.isArray(socialRes.data) ? socialRes.data : DEFAULT_SOCIAL_LINKS
  return { settings, socialLinks }
}

export function useSiteData() {
  const [data, setData] = useState(cache || { settings: DEFAULT_SETTINGS, socialLinks: DEFAULT_SOCIAL_LINKS })
  useEffect(() => {
    listeners.add(setData)
    if (!cache && !inflight) {
      inflight = loadSiteData()
        .then((d) => {
          cache = d
          listeners.forEach((fn) => fn(d))
        })
        .catch(() => {})
        .finally(() => {
          inflight = null
        })
    }
    return () => listeners.delete(setData)
  }, [])
  return data
}

/** Pick the _ar / _en variant of a setting. */
export function localized(settings, key, language) {
  const v = settings[`${key}_${language === 'ar' ? 'ar' : 'en'}`]
  return v === undefined || v === null || v === '' ? settings[`${key}_ar`] || settings[`${key}_en`] || '' : v
}

export function whatsappLink(settings, message) {
  const phone = String(settings.whatsapp_number || DEFAULT_SETTINGS.whatsapp_number).replace(/\D/g, '')
  return `https://wa.me/${phone}${message ? `?text=${encodeURIComponent(message)}` : ''}`
}
