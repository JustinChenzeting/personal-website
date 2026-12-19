// Local fixture for the HTTP contract. Contains no site material.
export {Sessions} from '../../deploy/locked/session.mjs';
import {lockedSite} from '../../deploy/locked/http.mjs';

export default lockedSite({
  base:'/sample/',
  prompt: error => '<input type="password"'+(error ? ' aria-invalid="true"':'')+'>',
  publicFile: () => null,
  content(path) {
    if (path === 'file.txt') return {body:'example',type:'text/plain'};
    if (!path) return {body:'welcome',type:'text/html'};
    return null;
  },
});
