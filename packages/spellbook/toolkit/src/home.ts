/**
 * Public surface of the home-directory helpers.
 *
 * Resolution rules live in `./home/directories.ts`; this module keeps the historical import path
 * and function names stable for the provider and internal tests.
 *
 * @module @meiyukichan/dsh-magica-toolkit/home
 */

export { dshHomePath, resolveDshHome, userHome } from './home/directories.ts'
