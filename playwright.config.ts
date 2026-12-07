import {defineConfig,devices} from '@playwright/test'
const channel=process.env.IMAGINE_BROWSER??'msedge'
export default defineConfig({testDir:'./tests',testMatch:'*.e2e.ts',workers:1,timeout:45000,
  use:{trace:'retain-on-failure'},
  projects:[
    {name:'desktop',use:{channel,viewport:{width:1440,height:900}}},
    {name:'tablet',use:{channel,viewport:{width:820,height:1180},hasTouch:true}},
    {name:'mobile',use:{...devices['iPhone 13'],channel,browserName:'chromium'}},
    ...(process.env.IMAGINE_WEBKIT?[{name:'webkit-mobile',use:{...devices['iPhone 13'],browserName:'webkit' as const}}]:[])
  ]
})
