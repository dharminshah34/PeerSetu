function profileLink(id) {
  return location.origin + location.pathname + '#profile/' + encodeURIComponent(id) + '/posts';
}

function postLink(id) {
  return location.origin + location.pathname + '#post-' + id;
}

export { profileLink, postLink };
