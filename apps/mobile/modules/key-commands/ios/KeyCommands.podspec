Pod::Spec.new do |s|
  s.name           = 'KeyCommands'
  s.version        = '1.0.0'
  s.summary        = 'Hardware keyboard shortcuts for Solar'
  s.description    = 'Registers UIKeyCommands (shown in the iPad shortcut overlay) and sends them to JavaScript.'
  s.author         = 'Le Trèfle 2.0'
  s.homepage       = 'https://letrefle.org'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.{h,m,swift}'
end
