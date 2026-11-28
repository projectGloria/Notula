import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { APP_NAME } from '@shared/appNames'
import { startQuickNote } from './startup'

app.commandLine.appendSwitch('disable-background-timer-throttling')

const data = path.join(app.getPath('appData'), 'notula')
fs.mkdirSync(data, { recursive: true })
app.setPath('userData', data)
app.setPath('sessionData', data)
app.setName(APP_NAME)
if (process.platform === 'win32') app.setAppUserModelId('com.nihil.notula')

startQuickNote()
