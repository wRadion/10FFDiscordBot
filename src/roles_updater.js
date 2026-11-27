const axios = require('axios').default;
const moment = require('moment');

const ROLES = require('../data/roles.json');
const LANGUAGES = require('../data/languages.json');

async function getUserInfos(user, url, langId, compUrl, logFunction) {
    const cleanUrl = url.endsWith('/') ? url.slice(0, url.length - 1) : url;
    const split = cleanUrl.split('/');
    const match = url.match(/10fastfingers\.com\/([^/]+)\/user/);
    const langIso = match ? match[1] : null;

    const userInfos = {
      name: split.reverse()[0].toLowerCase(),
      langId: langId,
      langIso: langId > 0 ? LANGUAGES[langId].iso : (langIso ?? null)
    };

    // Fetch profile from the 10FF API
    // (the HTML profile pages are behind a Cloudflare challenge and return 403 to the bot)
    let slug = userInfos.name;
    try { slug = decodeURIComponent(slug); } catch { /* keep raw slug */ }
    const profileUrl = `https://api.10fastfingers.com/account/profile/${encodeURIComponent(slug)}`;
    logFunction(`Fetching profile: GET ${profileUrl}`);
    const response = await axios.get(profileUrl, { validateStatus: status => status < 500 });
    logFunction(`Profile received: HTTP ${response.status}`);
    if (response.status !== 200 || !response.data?.user) {
      throw new Error(`Couldn't find the 10FF profile **${slug}**. Please check your profile URL`);
    }
    const profile = response.data;

    // Get 10FF profile description
    logFunction('Checking profile ownership...');
    const description = (profile.bio ?? '').toLowerCase();

    // Check if the profile is owned by the user
    // The username must not be surrounded by other username chars, so "bob" doesn't match "bobby"
    // The replace is there for escaping the chars used by regexp
    const tag = user.tag.toLowerCase().replace(/[.*+\-?^${}()|[\]\\]/g, '\\$&');
    const tagRegExp = new RegExp(`(?<![a-z0-9_.])${tag}(?![a-z0-9_.])`);
    if (!tagRegExp.test(description) && !description.includes(user.id)) {
      throw new Error(
        "Couldn't verify your identity." +
        ` Please write your Discord full tag (**${user.tag}**)` +
        ` OR your Discord ID (**${user.id}**) in your 10FF profile **description** and retry.;;👤`
      );
    }

    // Tests and Competitions Taken
    logFunction('Profile ownership verified. Reading test and competition counts...');
    userInfos.testsTaken = profile.testsTaken ?? 0;
    userInfos.competsTaken = profile.competitionsParticipated ?? 0;
    logFunction(`Profile counts: tests=${userInfos.testsTaken}, competitions=${userInfos.competsTaken}`);

    // Check if user has done at least one test
    if (userInfos.testsTaken <= 0) {
      throw new Error("You need to do at least one test on 10FF to have a WPM role (competitions are excluded).;;0⃣");
    }

    // Fetch WPMs
    const userId = profile.user.id;

    logFunction(`fetching wpms for ${userId} in lang ${userInfos.langIso}`);
    const data = await globalThis.fetch(`https://api.10fastfingers.com/game-mode/typing-test-results/flat-stats/${userId}${userInfos.langIso ? '?languageIso=' + userInfos.langIso : ''}`);
    logFunction(`WPM API response received: HTTP ${data.status}. Parsing JSON...`);
    const json = Array.from(await data.json());
    logFunction("json len: " + json.length);
    const wpms = json.map(d => ({ wpm: d.wpm, mode: d.typingMode })).sort((a, b) => b.wpm - a.wpm);

    // Set max WPMs user infos
    userInfos.maxNorm = wpms.find(w => w.mode === 'normal')?.wpm ?? 0;
    userInfos.maxAdv = wpms.find(w => w.mode === 'advanced')?.wpm ?? 0;
    // The history only contains the last tests of the language (normal and advanced combined),
    // so a mode can have no entry at all even if the user did tests in that mode.
    userInfos.hasNorm = wpms.some(w => w.mode === 'normal');
    userInfos.hasAdv = wpms.some(w => w.mode === 'advanced');
    logFunction(`wpms fetched (hasNorm=${userInfos.hasNorm}, hasAdv=${userInfos.hasAdv})`);

    // Get competition wpm (if any is given)
    // if (compUrl) {
    //   // Get comp hash
    //   const hashId = compUrl.match(/([a-f0-9]+)\/?$/)[1];

    //   // Get language
    //   const { data: { Competition: compData } } = await axios.post(
    //     'https://10fastfingers.com/competition/view',
    //     `hash_id=${hashId}`,
    //     { headers: {
    //       'x-requested-with': 'XMLHttpRequest',
    //     } }
    //   ).catch(reject);

    //   // Check if language is good
    //   const compLangId = parseInt(compData.speedtest_id);

    //   if (compLangId !== userInfos.langId) {
    //     reject("The competition URL you provided is not in the right language.");
    //     return;
    //   }

    //   // Get competition result
    //   const { data: compResultPage } = await axios.post(
    //     'https://10fastfingers.com/competitions/get_competition_rankings',
    //     `hash_id=${hashId}`,
    //     { headers: {
    //       'x-requested-with': 'XMLHttpRequest',
    //     } }
    //   );

    //   // Load HTML and get user WPM
    //   const $comp = cheerio.load(compResultPage);
    //   const compWpm = parseInt($comp(`tr[user_id=${userInfos.id}] .wpm:first`).text());

    //   if (isNaN(compWpm)) {
    //     reject("You didn't participate in the competition you provided or an error occured while trying to get your WPM.");
    //     return;
    //   }

    //   if (userInfos.maxNorm < compWpm) {
    //     userInfos.maxNorm = compWpm;
    //     logFunction(`Competition WPM detected: ${userInfos.maxNorm}`);
    //   }
    // }

    // Check Multilingual (at least 50 tests in 10 languages)
    // userInfos.multilingual = data.languages_sorted.filter(a => parseInt(a['0'].anzahl) >= 50).length >= 10;

    // Year age member
    let dateStr = profile.createdAt;
    if (dateStr && dateStr.length > 0) {
      const date = new Date(dateStr);
      logFunction(`Date detected: ${date}`);
      userInfos.ageInYears = moment().diff(date, 'years');
      logFunction(`Calculated: ${userInfos.ageInYears} years`);
      if (userInfos.ageInYears > 10) userInfos.ageInYears = 10;
    } else {
      userInfos.ageInYears = 0;
    }

    return userInfos;
}

module.exports = {
  async getRolesToUpdate(user, member, url, langId, norm, adv, compUrl, logFunction, callbackWarn) {
    const userInfos = await getUserInfos(user, url, langId, compUrl, logFunction);
    logFunction(`Calculating role changes: maxNorm=${userInfos.maxNorm}, maxAdv=${userInfos.maxAdv}, requestedNorm=${norm}, requestedAdv=${adv}`);
        const rolesToUpdate = {};
        rolesToUpdate.toAdd = [];
        rolesToUpdate.toRemove = [];
        rolesToUpdate.notes = [];

        // If a mode has no entry in the test history, we can't know the user's WPM for that mode:
        // its WPM and Verified roles are left untouched.
        const { hasNorm, hasAdv } = userInfos;
        if (!hasNorm) {
          if (norm) throw new Error(`No **normal** test found in your recent test history, so your **${norm} WPM** request can't be verified.;;🚫`);
          logFunction('No normal test in history: normal WPM roles left untouched.');
          rolesToUpdate.notes.push('No **normal** test found in your recent test history: your normal WPM role was left unchanged.');
        }
        if (!hasAdv) {
          if (adv) throw new Error(`No **advanced** test found in your recent test history, so your **${adv} WPM (Advanced)** request can't be verified.;;🚫`);
          logFunction('No advanced test in history: advanced WPM roles left untouched.');
          rolesToUpdate.notes.push('No **advanced** test found in your recent test history: your advanced WPM role was left unchanged.');
        }

        // Set automatically max norm/adv if none was requested
        const normRequested = !!norm;
        const advRequested = !!adv;
        if (!norm) norm = userInfos.maxNorm;
        if (!adv) adv = userInfos.maxAdv;

        // Check requested norm/adv WPM with max scores
        if (norm > userInfos.maxNorm) {
      throw new Error(`You can't have the **${norm}-${norm+9} WPM** role as your detected max normal WPM is **${userInfos.maxNorm} WPM**.;;🚫`);
        } else if (adv > userInfos.maxAdv) {
      throw new Error(`You can't have the **${adv}-${adv+9} WPM (Advanced)** role as your detected max advanced WPM is **${userInfos.maxAdv} WPM**.;;🚫`);
        }

        // Get current roles
        const currentRoles = member.roles.cache.map(role => role.id);

        norm = Math.floor(norm / 10);
        adv = Math.floor(adv / 10);

        // Get new roles
        const oldRoles = [];
        const newRoles = [];

        // WPM roles. The current role is kept (old === new means no change) when:
        // - the mode has no entry in the test history
        // - the detected max WPM is lower than the current role and no WPM was explicitly requested
        //   (the history only contains the last tests, so it doesn't mean the user got slower)
        const oldNormRoleIndex = Object.values(ROLES.norm).findIndex(role => currentRoles.includes(role));
        const oldAdvRoleIndex = Object.values(ROLES.adv).findIndex(role => currentRoles.includes(role));
        const oldNormRole = oldNormRoleIndex > -1 ? Object.values(ROLES.norm)[oldNormRoleIndex] : null;
        const oldAdvRole = oldAdvRoleIndex > -1 ? Object.values(ROLES.adv)[oldAdvRoleIndex] : null;
        const oldNormWpm = oldNormRoleIndex > -1 ? parseInt(Object.keys(ROLES.norm)[oldNormRoleIndex].split('-')[0]) : 0;
        const oldAdvWpm = oldAdvRoleIndex > -1 ? parseInt(Object.keys(ROLES.adv)[oldAdvRoleIndex].split('-')[0]) : 0;

        const keepNorm = !hasNorm || (!normRequested && oldNormRole && (norm * 10) < oldNormWpm);
        const keepAdv = !hasAdv || (!advRequested && oldAdvRole && (adv * 10) < oldAdvWpm);
        if (hasNorm && keepNorm) {
          logFunction(`Detected normal WPM (${userInfos.maxNorm}) lower than current role (${oldNormWpm}): normal WPM role left untouched.`);
          rolesToUpdate.notes.push(`Your best recent normal score (**${userInfos.maxNorm} WPM**) is lower than your current role: your normal WPM role was left unchanged.`);
        }
        if (hasAdv && keepAdv) {
          logFunction(`Detected advanced WPM (${userInfos.maxAdv}) lower than current role (${oldAdvWpm}): advanced WPM role left untouched.`);
          rolesToUpdate.notes.push(`Your best recent advanced score (**${userInfos.maxAdv} WPM**) is lower than your current role: your advanced WPM role was left unchanged.`);
        }

        newRoles.push(keepNorm ? oldNormRole : (norm > 0 ? ROLES.norm[`${norm * 10}-${(norm * 10) + 9}`] : null));
        newRoles.push(keepAdv ? oldAdvRole : (adv > 0 ? ROLES.adv[`${adv * 10}-${(adv * 10) + 9}`] : null));
        oldRoles.push(oldNormRole);
        oldRoles.push(oldAdvRole);

        // Remove Verified if new WPM > old WPM
        const removeVerified = hasNorm && currentRoles.includes(ROLES.verified) && ((norm * 10) > oldNormWpm);
        if (removeVerified) rolesToUpdate.toRemove.push(ROLES.verified);
        const removeVerifiedAdv = hasAdv && currentRoles.includes(ROLES.verifiedAdv) && ((adv * 10) > oldAdvWpm);
        if (removeVerifiedAdv) rolesToUpdate.toRemove.push(ROLES.verifiedAdv);

        // Tests/Compets Taken roles
        userInfos.testsTaken = userInfos.testsTaken > 10000 ? 10000 : Math.floor(userInfos.testsTaken / 2500) * 2500;
        userInfos.competsTaken = userInfos.competsTaken > 10000 ? 10000 : Math.floor(userInfos.competsTaken / 2500) * 2500;
        newRoles.push(ROLES.testsTaken[userInfos.testsTaken.toString()]);
        newRoles.push(ROLES.competsTaken[userInfos.competsTaken.toString()]);
        oldRoles.push(Object.values(ROLES.testsTaken).find(role => currentRoles.includes(role)));
        oldRoles.push(Object.values(ROLES.competsTaken).find(role => currentRoles.includes(role)));

        // Add old/new roles into rolesToUpdate
        for (let i = 0; i < oldRoles.length; ++i) {
          const newrole = newRoles[i];
          const oldrole = oldRoles[i];
          if (newrole !== oldrole) {
            if (newrole) rolesToUpdate.toAdd.push(newrole);
            if (oldrole) rolesToUpdate.toRemove.push(oldrole);
          }
        }

        // Warn moderators if new WPM > 200
        const wpmRoles = [];
        if (norm >= 20) {
          for (let role of rolesToUpdate.toAdd) {
            let wpmNormRoleIndex = Object.values(ROLES.norm).indexOf(role);
            if (wpmNormRoleIndex >= 0) wpmRoles.push(`${Object.keys(ROLES.norm)[wpmNormRoleIndex]} WPM`);
          }
        }
        if (adv >= 20) {
          for (let role of rolesToUpdate.toAdd) {
            let wpmAdvRoleIndex = Object.values(ROLES.adv).indexOf(role);
            if (wpmAdvRoleIndex >= 0) wpmRoles.push(`${Object.keys(ROLES.adv)[wpmAdvRoleIndex]} WPM (Advanced)`)
          }
        }
    if (wpmRoles.length > 0) {
      try {
        await callbackWarn(userInfos.maxNorm, userInfos.maxAdv, wpmRoles, removeVerified, removeVerifiedAdv);
      } catch (error) {
        logFunction(`Could not notify moderators: ${error.message}`);
      }
    }

        // Specials Roles
        function specialRole(boolean, role) {
          if (boolean) {
            if (!currentRoles.includes(role)) rolesToUpdate.toAdd.push(role);
          } else if (currentRoles.includes(role)) rolesToUpdate.toRemove.push(role);
        }

        // specialRole(userInfos.supporter, ROLES.supporter);
        // specialRole(userInfos.translator, ROLES.translator);
        // specialRole(userInfos.completionist, ROLES.completionist);
        // specialRole(userInfos.multilingual, ROLES.multilingual);

        if (userInfos.ageInYears > 0) {
          const yearRole = ROLES.age[userInfos.ageInYears];
          const yearBeforeRole = ROLES.age[userInfos.ageInYears - 1];
          if (yearBeforeRole && currentRoles.includes(yearBeforeRole))
            rolesToUpdate.toRemove.push(yearBeforeRole);
          specialRole(true, yearRole);
        }

    logFunction(`Role changes calculated: add=[${rolesToUpdate.toAdd.join(', ')}], remove=[${rolesToUpdate.toRemove.join(', ')}]`);
    return rolesToUpdate;
  },
};
