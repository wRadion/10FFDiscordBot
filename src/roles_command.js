const rolesUpdater = require('./roles_updater');

const config = require('../data/config.json');
const colors = require('../data/colors.json');

// Interaction tokens are valid for 15 minutes, keep a safety margin.
const INTERACTION_REPLY_TIMEOUT = 14 * 60 * 1000;

module.exports = {
  async execute(server, { interaction, user, member, url, langId, norm, adv, compUrl }) {
    const startTime = Date.now();

    // Setup log function
    function logFunction(msg) { console.log(`[${user.username}] ${msg}`); }

    // Edit the (ephemeral) command reply. If the interaction expired (request waited too long in the queue),
    // fall back to a DM when `dmFallback` is set.
    async function respond(msg, { dmFallback = true } = {}) {
      if (Date.now() - interaction.createdTimestamp < INTERACTION_REPLY_TIMEOUT) {
        try {
          logFunction('Editing command reply...');
          await interaction.editReply(msg);
          logFunction('Command reply updated.');
          return;
        } catch (e) {
          logFunction(`Could not edit command reply - ${e.name}: ${e.message}`);
        }
      }
      if (!dmFallback) return;
      try {
        logFunction('Sending response by DM...');
        const dm = await user.createDM();
        await dm.send(msg);
        logFunction('Response DM sent.');
      } catch (e) {
        // User can't receive DMs
        logFunction(`Could not send DM - ${e.name}: ${e.message}`);
      }
    }

    logFunction('Processing request...');
    await respond({
      embeds: [{
        color: colors.waiting,
        description: `:hourglass: **Processing your request. Please wait...**`
      }]
    }, { dmFallback: false });

    try {
      // Get roles (ids) to add/remove
      const roles = await rolesUpdater.getRolesToUpdate(user, member, url, langId, norm, adv, compUrl, logFunction,
        // callback Warn
        async (maxNorm, maxAdv, wpmRoles, removedVerified, removedVerifiedAdv) => {
          for (let id of Object.values(config.moderators)) {
            logFunction(`Fetching moderator ${id}...`);
            const moderatorMember = await server.members.fetch(id);
            const moderatorUser = moderatorMember.user;

            logFunction(`Creating DM channel for moderator ${id}...`);
            const modDm = await moderatorUser.createDM();
            logFunction(`Sending moderator notification to ${id}...`);
            await modDm.send(
              (process.env.DEBUG ? '**This is a DEBUG message, please ignore it**\n\n' : '') +
              `:warning: Heads up, **${moderatorUser.username}**!\n\n` +
              `User **${user.tag}** (__${member.nickname || user.username}__) updated his WPM roles.\n` +
              `Here is the 10FF profile link he provided: ${url}\n` +
              `His max detected WPMs are **${maxNorm} WPM** and **${maxAdv} WPM (Advanced)**.\n` +
              `The following 200WPM+ roles were added:\n` +
              wpmRoles.map(r => `- **${r}**\n`).join('\n') +
              (removedVerified ? `:negative_squared_cross_mark: His **Verified** role has been removed.` : `:question: He didn't have the **Verified** role.`) +
              (removedVerifiedAdv ? `:negative_squared_cross_mark: His **Verified (Advanced)** role has been removed.` : `:question: He didn't have the **Verified (Advanced)** role.`)
            );
            logFunction(`Moderator ${id} notified.`);
          }
        }
      );
      const addedRoles = [];
      const removedRoles = [];

      // Add roles to add
      for (const id of roles.toAdd) {
        logFunction(`Fetching role ${id} to add...`);
        const role = await server.roles.fetch(id);
        addedRoles.push(role.name);
        if (process.env.NODE_ENV === "production") {
          logFunction(`Adding role '${role.name}' (${id})...`);
          await member.roles.add(id, `Added by Auto-Roles Bot`);
          logFunction(`Role '${role.name}' was given to ${user.tag}`);
        }
      }

      // Remove roles to remove
      for (const id of roles.toRemove) {
        logFunction(`Fetching role ${id} to remove...`);
        const role = await server.roles.fetch(id);
        removedRoles.push(role.name);
        if (process.env.NODE_ENV === "production") {
          logFunction(`Removing role '${role.name}' (${id})...`);
          await member.roles.remove(id, `Removed by Auto-Roles Bot`);
          logFunction(`Role '${role.name}' was removed from ${user.tag}`);
        }
      }

      // Extra information (e.g. a WPM role left unchanged because of missing test history)
      const notes = roles.notes.length > 0 ? `\n\n${roles.notes.map(n => `:warning: ${n}`).join('\n')}` : '';

      if (addedRoles.length > 0 || removedRoles.length > 0) {
        // If there are roles added/removed
        await respond({
          embeds: [{
            color: colors.success,
            description:
              (`:white_check_mark: **Success!**\n\n` +
              (addedRoles.length > 0 ? `The following roles were __added__:\n${addedRoles.map(r => `- **${r}**`).join('\n')}\n\n` : '') +
              (removedRoles.length > 0 ? `The following roles were __removed__:\n${removedRoles.map(r => `- **${r}**`).join('\n')}` : '')).trimEnd() +
              notes
          }]
        });
      } else {
        // Else if there are no roles to add/remove
        await respond({
          embeds: [{
            color: colors.info,
            description: ":information_source: Your roles are up to date! _(No roles to add or remove)_" + notes
          }]
        });
      }

      logFunction(`Done (${(Date.now() - startTime)/1000} sec)`);
    } catch (error) {
      // callback Error
      logFunction(`Error: ${error}`);
      logFunction(`Error details: status=${error?.response?.status ?? error?.status ?? 'unknown'}, code=${error?.code ?? 'unknown'}`);

      const split = (error instanceof Error ? error.message : String(error)).split(';;');
      const errorCut = split[0];
      const emoji = split.length > 1 ? split[1] : null;

      let hint = '';
      if (emoji === "👤") {
        hint = `👤 Please copy this: \`${user.tag}\` or this: \`${user.id}\` in your **10FF profile description** so I can verify that this 10FF profile is yours.\n\n`;
      } else if (emoji === "0⃣") {
        hint = `0⃣ You have to do **at least one test** to have a WPM role (competitions don't count).\n\n`;
      }

      await respond({
        embeds: [{
          color: colors.error,
          description: `:x: ${emoji && !hint ? `${emoji} ` : ''}**Error:** ${errorCut}\n\n` +
            hint +
            `Please read https://github.com/wRadion/10FFDiscordBot for more help or contact **@wRadion** if this issue persist.`
        }]
      });

      logFunction(`Done (${(Date.now() - startTime)/1000} sec)`);
    }
  },
};
