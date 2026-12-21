Pod::Spec.new do |s|
  s.name           = 'DocumentScanner'
  s.version        = '1.0.0'
  s.summary        = 'Document scanning and PDF pages for Solar'
  s.description    = 'Scans documents with VisionKit and draws the pages of a PDF as images with PDFKit.'
  s.author         = 'Le Trèfle 2.0'
  s.homepage       = 'https://letrefle.org'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'VisionKit', 'PDFKit'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.{h,m,swift}'
end
