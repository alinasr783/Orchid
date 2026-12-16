import { useParams, Link } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { ChevronLeft, MessageCircle, Wrench, CheckCircle } from 'lucide-react'
import { useLanguage } from '../contexts/useLanguage'
import { useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useSiteData, whatsappLink } from '../lib/siteData'
import { serviceIcon } from '../lib/serviceIcons'

export default function ServiceDetail() {
  const { id } = useParams()
  const { t, dir, language } = useLanguage()
  const { settings } = useSiteData()
  const [service, setService] = useState(null)
  const [loading, setLoading] = useState(true)

  const fetchService = useCallback(async () => {
    try {
      if (!supabase) throw new Error('Supabase not configured')
      const { data, error } = await supabase
        .from('services')
        .select('*')
        .eq(/^\d+$/.test(String(id)) ? 'id' : 'slug', id)
        .single()

      if (error) throw error
      setService(data)
    } catch (error) {
      if (import.meta.env.DEV) console.error('Error fetching service:', error)
    } finally {
      setLoading(false)
    }
  }, [id])
  
  useEffect(() => {
    const idTimer = setTimeout(() => {
      fetchService()
    }, 0)
    return () => clearTimeout(idTimer)
  }, [fetchService])

  const handleWhatsAppClick = () => {
    const message = dir === 'ar' 
      ? `مرحباً، أود طلب الخدمة: ${service?.title_ar || service?.title_en}`
      : `Hello, I would like to order the service: ${service?.title_en || service?.title_ar}`
    
    window.open(whatsappLink(settings, message), '_blank')
  }

  const handleCustomServiceClick = () => {
    const message = dir === 'ar' 
      ? `مرحباً، أحتاج إلى خدمة مخصصة. هل يمكنكم المساعدة؟`
      : `Hello, I need a custom service. Can you help?`
    
    window.open(whatsappLink(settings, message), '_blank')
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <Wrench className="h-12 w-12 text-slate-400 mx-auto mb-4" />
          <p className="text-slate-600">{t('loading')}</p>
        </div>
      </div>
    )
  }

  if (!service) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <Wrench className="h-12 w-12 text-slate-400 mx-auto mb-4" />
          <p className="text-slate-600">{t('error')}</p>
          <Link to="/services" className="text-emerald-600 hover:text-emerald-700 mt-4 inline-block">
            ← {t('ourServices')}
          </Link>
        </div>
      </div>
    )
  }

  const ServiceIcon = serviceIcon(service.icon)
  const features = (language === 'ar' ? service.features_ar : service.features_en) || []
  const details = language === 'ar' ? service.details_ar || service.details_en : service.details_en || service.details_ar

  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="max-w-4xl mx-auto px-6">
        {/* Back Button */}
        <Link 
          to="/services" 
          className="inline-flex items-center gap-2 text-emerald-600 hover:text-emerald-700 mb-8 transition-colors"
        >
          <ChevronLeft className="h-5 w-5" />
          {t('ourServices')}
        </Link>

        <div className="bg-white rounded-xl shadow-lg overflow-hidden">
          <div className="p-8">
            <div className="grid md:grid-cols-2 gap-8">
              {/* Service Icon */}
              <div className="space-y-4">
                {service.image_url ? (
                  <img src={service.image_url} alt={service.title_en || ''} className="aspect-square w-full object-cover rounded-lg" />
                ) : (
                  <div className="aspect-square bg-slate-100 rounded-lg flex items-center justify-center">
                    <ServiceIcon className="h-24 w-24 text-emerald-500" />
                  </div>
                )}
              </div>

              {/* Service Details */}
              <div className="space-y-6">
                <div>
                  <h1 className="text-3xl font-bold text-slate-900 mb-2">
                    {language === 'ar' ? service.title_ar || service.title_en : service.title_en || service.title_ar}
                  </h1>
                  <p className="text-slate-600">
                    {language === 'ar' ? service.description_ar || service.description_en : service.description_en || service.description_ar}
                  </p>
                  {features.length > 0 && (
                    <ul className="mt-4 space-y-2">
                      {features.map((f, i) => (
                        <li key={i} className="flex items-center gap-2 text-sm text-slate-700">
                          <CheckCircle className="h-4 w-4 text-emerald-500 flex-shrink-0" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="space-y-4">
                  <button
                    onClick={handleWhatsAppClick}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-lg font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="h-5 w-5" />
                    {t('orderService')}
                  </button>

                  <button
                    onClick={handleCustomServiceClick}
                    className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 px-6 py-3 rounded-lg font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="h-5 w-5" />
                    {t('needCustomService')}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Additional Information */}
          {details && (
            <div className="border-t border-slate-200 p-8">
              <h2 className="text-xl font-semibold text-slate-900 mb-4">
                {language === 'ar' ? 'تفاصيل الخدمة' : 'Service Details'}
              </h2>
              <div className="prose prose-slate max-w-none">
                <p className="text-slate-600 whitespace-pre-line">{details}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
