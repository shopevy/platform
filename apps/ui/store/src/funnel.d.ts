// The ad-attribution snippet src/tracking loads on mystore.shopevy.com only (#1986).
interface Window {
  funnel?: {
    identify: (userId: string, traits?: { email?: string; plan?: string }) => void
    track: (event: string, props?: Record<string, string>) => void
    consent: (state: 'granted' | 'denied') => void
    showConsent: () => void
  }
}
